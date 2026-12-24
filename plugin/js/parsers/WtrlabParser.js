"use strict";

parserFactory.register("wtr-lab.com", () => new WtrlabParser());

class WtrlabParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 12000;
        this.rawDecryptKey = null;
    }

    populateUIImpl() {
        document.getElementById("removeChapterNumberRow").hidden = false; 
        // raw download no longer supported as the raw text is encoded and i don't know how.
        // leaving old code in case it gets solved.
        document.getElementById("selectTranslationAiRow").hidden = false;
        document.getElementById("selectRetryLongerRow").hidden = false;  
    }

    async getChapterUrls(dom) {
        let tocHtml = (await HttpClient.wrapFetch(dom.baseURI)).responseXML;
        let json = tocHtml.querySelector("script#__NEXT_DATA__")?.textContent;
        json = JSON.parse(json);
        this.magickey = json?.buildId;
        let leaves = tocHtml.baseURI.split("/");
        let novelIndex = leaves.indexOf("novel");
        let language = leaves[novelIndex - 1];
        let id = leaves[novelIndex + 1];
        let slug = leaves[leaves.length - 1].split("?")[0];
        this.slug = slug;
        let chapters = (await HttpClient.fetchJson("https://wtr-lab.com/api/chapters/" + id)).json;
        let serie_id = chapters.chapters[0].serie_id;
        try {
            let terms = (await HttpClient.fetchJson("https://wtr-lab.com/api/v2/user/config")).json;
            terms = terms?.config?.terms.filter(a => (a[4] == null) || (a[4].includes(serie_id)));
            terms = terms.map(a => ({from:a[2].split("|").filter(a => a != ""), to:a[1]}));
            let index = 0;
            this.termsuser = [];
            for (let i = 0; i < terms.length; i++) {
                for (let j = 0; j < terms[i].from.length; j++) {
                    this.termsuser[index] = ({from: terms[i].from[j], to: terms[i].to});
                    index++;
                }
            }

        } catch (error) {
            this.termsuser = [];
        }
        //entire stories have their own terms that superseed the chapter ones
        try {
            let terms = (await HttpClient.fetchJson("https://wtr-lab.com/api/v2/reader/terms/"+id+".json")).json;
            let termstmp = {};
            for (let i = 0; i < terms?.glossaries?.length; i++) {
                for (let j = 0; j < terms.glossaries[i]?.data?.terms?.length; j++) {
                    if (terms.glossaries[i]?.data.terms[j]?.length>1 && terms.glossaries[i]?.data.terms[j][0].length>0) {
                        termstmp[terms.glossaries[i].data.terms[j][1]] = terms.glossaries[i].data.terms[j][0][0];
                    }
                }
            }
            this.termsstory = [];
            let index = 0;
            for (let key in termstmp) {
                this.termsstory[index++] = ({from: key, to: termstmp[key]});
            }
        } catch (error) {
            this.termsstory = [];
        }
        return chapters.chapters.map(a => ({
            sourceUrl: "https://wtr-lab.com/"+language+"/novel/"+id+"/"+slug+"/chapter-"+a.order, 
            title: (document.getElementById("removeChapterNumberCheckbox").checked)?a.title:a.order+": "+a.title,
            isIncludeable: !a.locked
        }));
    }


    async loadEpubMetaInfo(dom) {
        let tocHtml = (await HttpClient.wrapFetch(dom.baseURI)).responseXML;
        let json = tocHtml.querySelector("script#__NEXT_DATA__")?.textContent;
        json = JSON.parse(json);
        this.img = json?.props.pageProps.serie.serie_data.data.image;
        return;
    }

    formatTitle(link) {
        let span = link.querySelector("span").textContent.trim();
        let num = link.querySelector("b").textContent.trim().replace("#", "");
        return num + ": " + span;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1");
    }

    findCoverImageUrl() {
        return this.img;
    }

    extractSubject(dom) {
        let tagsgenre = [...dom.querySelectorAll("span.genre")].map(a => a.textContent);
        let tagstags = [...dom.querySelectorAll(".tags a.tag")].map(a => a.textContent.replace(",", ""));
        let tags = tagsgenre;
        tags = tags.concat(tagstags);
        return tags.map(e => e.trim()).join(", ");
    }

    extractDescription(dom) {
        let desc = dom.querySelector("span.description");
        return desc.textContent.trim();
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div#contents-tabpane-about")];
    }

    extractAuthor(dom) {
        let spans = [...dom.querySelectorAll("span")];
        let authorSpan = spans.find(span => span.textContent.trim() === "Author");
        if (authorSpan && authorSpan.nextElementSibling) {
            let links = [...authorSpan.nextElementSibling.querySelectorAll("a")];
            if (links.length > 0) {
                return links.map(link => link.textContent.trim()).join(" - ");
            }
        }
        return super.extractAuthor(dom);
    }

    static base64ToBytes(b64) {
        let binary = atob(b64);
        let bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    static parseRawDecryptKeyFromJs(js) {
        if (!js || !js.includes("arr:") || !js.includes("AES-GCM")) {
            return null;
        }
        let match = js.match(/\.encode\(["']([A-Za-z0-9_-]{32,})["']\.slice\(0,\s*32\)\)/)
            || js.match(/\.encode\(["']([A-Za-z0-9_-]{32})["']\)/);
        return match ? match[1].slice(0, 32) : null;
    }

    async discoverRawDecryptKey(chapterUrl) {
        if (this.rawDecryptKey) {
            return this.rawDecryptKey;
        }
        let html = await HttpClient.fetchText(chapterUrl);
        let chunkPaths = [...new Set(
            [...html.matchAll(/\/_next\/static\/chunks\/[^"\\]+\.js/g)].map(m => m[0])
        )];
        const batchSize = 6;
        for (let i = 0; i < chunkPaths.length; i += batchSize) {
            let batch = chunkPaths.slice(i, i + batchSize);
            let texts = await Promise.all(
                batch.map(p => HttpClient.fetchText(`https://wtr-lab.com${p}`).catch(() => ""))
            );
            for (let js of texts) {
                let key = WtrlabParser.parseRawDecryptKeyFromJs(js);
                if (key) {
                    this.rawDecryptKey = key;
                    return key;
                }
            }
        }
        throw new Error("Could not dynamically discover wtr-lab.com raw chapter decryption key.");
    }

    async decryptEncodedField(value, chapterUrl) {
        if (typeof value !== "string" || (!value.startsWith("arr:") && !value.startsWith("str:"))) {
            return value;
        }
        let isArray = value.startsWith("arr:");
        let parts = value.slice(4).split(":");
        if (parts.length !== 3) {
            throw new Error("Invalid encrypted wtr-lab chapter format.");
        }
        let iv = WtrlabParser.base64ToBytes(parts[0]);
        let tag = WtrlabParser.base64ToBytes(parts[1]);
        let ciphertext = WtrlabParser.base64ToBytes(parts[2]);
        let combined = new Uint8Array(ciphertext.length + tag.length);
        combined.set(ciphertext);
        combined.set(tag, ciphertext.length);

        let secret = await this.discoverRawDecryptKey(chapterUrl);
        let keyBytes = new TextEncoder().encode(secret.slice(0, 32));
        let aesKey = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
        let plainBuffer = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, combined);
        let decoded = new TextDecoder("utf-8").decode(plainBuffer);
        return isArray ? JSON.parse(decoded) : decoded;
    }

    async fetchChapter(url) {
        let leaves = url.split("/");
        let novelIndex = leaves.indexOf("novel");
        let language = leaves[novelIndex - 1];
        let id = leaves[novelIndex + 1];
        let chapterPart = leaves[leaves.length - 1];
        let chapter = chapterPart.startsWith("chapter-")
            ? chapterPart.slice(8)
            : chapterPart;
        let useRawWeb = Boolean(document.getElementById("selectTranslationAiCheckbox")?.checked);
        let fetchUrl = "https://wtr-lab.com/api/reader/get";
        let formData = 
            {
                "translate": useRawWeb ? "web" : "ai",
                "language":language,
                "raw_id":id,
                "chapter_no":chapter,
                "retry":false,
                "force_retry":false
            };
        let header = {"Content-Type": "application/json;charset=UTF-8"};
        let options = {
            method: "POST",
            body: JSON.stringify(formData),
            headers: header,
            parser: this
        };
        let json = (await HttpClient.fetchJson(fetchUrl, options)).json;
        let contentjson = json.content_url
            ? (await HttpClient.fetchJson("https://wtr-lab.com"+json.content_url)).json
            : json;
        if (contentjson?.data?.data) {
            let inner = contentjson.data.data;
            if (typeof inner.body === "string" && (inner.body.startsWith("arr:") || inner.body.startsWith("str:"))) {
                inner.body = await this.decryptEncodedField(inner.body, url);
            }
            if (typeof inner.title === "string" && (inner.title.startsWith("arr:") || inner.title.startsWith("str:"))) {
                inner.title = await this.decryptEncodedField(inner.title, url);
            }
        }
        return this.buildChapter(contentjson, url);
    }
    
    isCustom200Error(response) {
        if (response.json?.code == "CHAPTER_LOCKED") {
            return true;
        }
        if (!response.json?.content_url && !response.json?.data?.data?.body) {
            return true;
        }
        if (response.json.requireTurnstile) {
            return true;
        }
        return false;
    }

    setCustom200ErrorResponse(url, wrapOptions, checkedresponse) {
        if (checkedresponse.json?.code == "CHAPTER_LOCKED") {
            let newresp = {};
            newresp.wrapOptions = wrapOptions;
            newresp.response = {};
            newresp.response.url = this.PostToUrl(checkedresponse.response.url, JSON.parse(wrapOptions.fetchOptions.body));
            newresp.response.status = 999;
            newresp.response.retryDelay = [];
            newresp.errorMessage = "Fetch of URL '"+newresp.response.url+"' failed.\nThe Chapter isn't Ai translated.";
            return newresp;
        }
        if (checkedresponse.json.requireTurnstile || checkedresponse.json.code == 1401) {
            let newresp = {};
            newresp.url = url;
            newresp.wrapOptions = wrapOptions;
            newresp.response = {};
            newresp.response.url = this.PostToUrl(checkedresponse.response.url, JSON.parse(wrapOptions.fetchOptions.body));
            newresp.response.status = 403;
            return newresp;
        } else {
            let newresp = {};
            newresp.url = url;
            newresp.wrapOptions = wrapOptions;
            newresp.response = {};
            newresp.response.url = this.PostToUrl(checkedresponse.response.url, JSON.parse(wrapOptions.fetchOptions.body));
            newresp.response.status = 999;
            if (document.getElementById("selectRetryLongerCheckbox").checked) {
                newresp.response.retryDelay = [80,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120,120];
            } else {
                newresp.response.retryDelay = [80,40,25,25,25];
            }
            newresp.errorMessage = "Fetch of URL '"+newresp.response.url+"' failed.\nThe server sends an empty Chapter try to open the URL and try again if you can see the Chapter on the normal website.\nIt could also be that you try to get an Ai translated novel that isn't Ai tranlated.";
            return newresp;
        }
    }

    PostToUrl(url, body) {
        let hostname = new URL(url).hostname;
        let translate = body.translate;
        let language = body.language;
        let raw_id = body.raw_id;
        let chapter_no = body.chapter_no;
        return "https://"+hostname+"/"+language+"/novel/"+raw_id+"/"+this.slug+"/chapter-"+chapter_no+"?service="+translate;
    }

    buildChapter(json, url) {
        let leaves = url.split("/");
        let chapter = leaves[leaves.length - 1].replace("chapter-","");
        let newDoc = Parser.makeEmptyDocForContent(url);
        let title = newDoc.dom.createElement("h1");
        title.textContent = this.replaceTextWithCustomTerms(json, ((document.getElementById("removeChapterNumberCheckbox").checked)?"":chapter+": ")+json.data.data.title);
        newDoc.content.appendChild(title);
        let br = newDoc.dom.createElement("br");
        let imagecounter = 0;
        for (let element of json.data.data.body) {
            if (element == "[image]") {
                let imgnode = newDoc.dom.createElement("img");
                let imghref = json.data.data?.images?.[imagecounter++]??"";
                if (imghref == "") {
                    continue;
                }
                imgnode.src = imghref;
                newDoc.content.appendChild(imgnode);
            } else {
                let pnode = newDoc.dom.createElement("p");
                let newtext = this.replaceTextWithCustomTerms(json, element);
                pnode.textContent = newtext;
                newDoc.content.appendChild(pnode);
            }
            newDoc.content.appendChild(br);
        }
        return newDoc.dom;
    }

    replaceTextWithCustomTerms(json, element) {
        let newtext = element;
        // replace chapter provided translation with story one
        for (let i = 0; i < json?.data?.data?.glossary_data?.terms?.length??0; i++) {
            for (let term of this.termsstory) {
                if ((json.data.data.glossary_data.terms[i][1]??"") == term?.from) {
                    json.data.data.glossary_data.terms[i][0] = term?.to;
                }
            }
        }
        // replace chapter provided translation with user one
        for (let i = 0; i < json?.data?.data?.glossary_data?.terms?.length??0; i++) {
            for (let term of this.termsuser) {
                if ((json.data.data.glossary_data.terms[i][1]??"") == term?.from) {
                    json.data.data.glossary_data.terms[i][0] = term?.to;
                }
            }
        }
        // replace with provided translation
        for (let i = 0; i < json?.data?.data?.glossary_data?.terms?.length??0; i++) {
            let term = json.data.data.glossary_data.terms[i][0]??"※"+i+"⛬";
            newtext = newtext.replaceAll("※"+i+"⛬", term);
            newtext = newtext.replaceAll("※" + i + "〓", term);
        }
        // replace custom terms
        for (let term of this.termsuser) {
            newtext = newtext.replaceAll(term?.from, term?.to);
        }
        // patch
        // replace with provided chapter patch wtf?!? why are there so many different terms patches etc.?
        for (let i = 0; i < json?.data?.data?.patch?.length??0; i++) {
            newtext = newtext.replaceAll(json?.data?.data?.patch[i].zh, " "+json?.data?.data?.patch[i].en);
        }
        return newtext;
    }

}
