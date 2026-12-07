"use strict";

parserFactory.registerUrlRule(
    url => (util.extractHostName(url).includes("69shu")),
    () => new ShuParser()
);
parserFactory.register("69shuba.tw", () => new _69shuTwParser());
parserFactory.registerDeadSite("69yuedu.net", () => new _69yueduParser());

class ShuParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let tocUrl = dom.querySelector("a.more-btn").href;
        let toc = (await HttpClient.wrapFetch(tocUrl, this.makeOptions())).responseXML;
        let menu = toc.querySelector("#catalog ul");
        return util.hyperlinksToChapterList(menu).reverse();
    }

    findContent(dom) {
        return dom.querySelector("div.txtnav");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("div.booknav2 h1").textContent;
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.bookbox");
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelectorAll(".booknav2 a")[1];
        return authorLabel?.textContent ?? super.extractAuthor(dom);
    }

    extractLanguage() {
        return "zh";
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, ".txtinfo, #txtright, .bottom-ad");
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll(".booknav2 > p:nth-child(3) a")];

        let tagHeader = dom.querySelector(".tagtitle");
        if (tagHeader?.textContent == "标签") {
            let tags = [...dom.querySelectorAll("#tagul a")];
            return [...genres, ...tags].map(e => e.textContent).join(", ");
        }

        return genres.map(e => e.textContent).join(", ");
    }

    extractDescription(dom) { // We only take the first p element that holds the description, the second one holds the story keywords.
        return dom.querySelector(".navtxt > p:nth-child(1)").textContent.trim();
    }

    async fetchChapter(url) {
        // site does not tell us gb18030 is used to encode text
        return (await HttpClient.wrapFetch(url, this.makeOptions())).responseXML;
    }

    makeOptions() {
        return ({
            makeTextDecoder: () => new TextDecoder("gb18030")
        });
    }
}

class _69yueduParser extends ShuParser {
    constructor() {
        super();
    }

    async getChapterUrls(dom) {
        let tocUrl = dom.querySelector("a.btn").href;
        let toc = (await HttpClient.wrapFetch(tocUrl, this.makeOptions())).responseXML;
        let menu = toc.querySelector("#chapters ul");
        return util.hyperlinksToChapterList(menu);
    }

    makeOptions() {
        return ({
            makeTextDecoder: () => new TextDecoder("gbk")
        });
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1");
    }

    findContent(dom) {
        return dom.querySelector("div.content");
    }
}

class _69shuTwParser extends ShuParser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let tocDom = dom;
        let tocLink = dom.querySelector("table.book-op a[href^='/indexlist/'], ul.last9 li.more a[href^='/indexlist/'], .book-op > tbody tr td:nth-child(2) a");
        if (tocLink != null && !dom.baseURI.includes("/indexlist/")) {
            tocDom = (await HttpClient.wrapFetch(tocLink.href)).responseXML;
        }

        let firstPage = _69shuTwParser.extractTocPage(tocDom, dom.baseURI);
        let chapters = [...firstPage.chapters];
        chapterUrlsUI?.showTocProgress(chapters);

        let totalPages = tocDom.querySelectorAll("#indexselect-top option").length || 1;
        for (let page = 2; page <= totalPages; ++page) {
            let pageUrl = firstPage.pageUrlFor(page);
            if (util.isNullOrEmpty(pageUrl)) {
                break;
            }
            await util.sleep(this.minimumThrottle);
            let pageDom = (await HttpClient.wrapFetch(pageUrl)).responseXML;
            let partial = _69shuTwParser.extractTocPage(pageDom, dom.baseURI).chapters;
            chapters.push(...partial);
            chapterUrlsUI?.showTocProgress(partial);
        }

        return chapters;
    }

    static extractTocPage(tocDom, baseURI) {
        let bytes = _69shuTwParser.decryptPagePayload(tocDom);
        if (bytes != null) {
            let text = _69shuTwParser.bytesToLatin1(bytes);
            let lines = text.split("\n");
            let mode = lines[0];
            let prefix = lines[1] || "";
            let suffix = lines[2] || "";
            let ids = [];
            if (mode === "1") {
                let parts = (lines[3] || "").split(",");
                let n = 0;
                for (let i = 0; i < parts.length; ++i) {
                    if (parts[i] === "") {
                        continue;
                    }
                    n = i === 0 ? parseInt(parts[i], 36) : (n + parseInt(parts[i], 36));
                    ids.push(String(n));
                }
            } else {
                ids = (lines[3] || "").split("\t").filter(Boolean);
            }

            let items = [...tocDom.querySelectorAll("ul.last9 li:not(.title) .ch-item")];
            let chapters = [];
            for (let i = 0; i < Math.min(items.length, ids.length); ++i) {
                let relUrl = prefix + ids[i] + suffix;
                chapters.push({
                    sourceUrl: new URL(relUrl, baseURI).href,
                    title: items[i].textContent.trim()
                });
            }

            let pagePrefix = lines[5] || "";
            let pageSuffix = lines[6] || "";
            return {
                chapters: chapters,
                pageUrlFor: page => {
                    if (!util.isNullOrEmpty(pagePrefix)) {
                        return new URL(pagePrefix + String(page) + pageSuffix, baseURI).href;
                    }
                    return _69shuTwParser.fallbackTocPageUrl(tocDom, baseURI, page);
                }
            };
        }

        // Fallback for non-encrypted TOC pages
        let nodes = [...tocDom.querySelectorAll(".last9 li:not(.title) :is(a, span.protected-chapter-link)")];
        let chapters = nodes.map(el => {
            if (el.tagName === "A") {
                return util.hyperLinkToChapter(el);
            }
            return {
                sourceUrl: new URL(el.dataset.cidUrl, baseURI).href,
                title: el.textContent.trim()
            };
        });
        return {
            chapters: chapters,
            pageUrlFor: page => _69shuTwParser.fallbackTocPageUrl(tocDom, baseURI, page)
        };
    }

    static fallbackTocPageUrl(tocDom, baseURI, page) {
        let opt = tocDom.querySelectorAll("#indexselect-top option")[page - 1];
        let val = opt?.getAttribute("value");
        if (!util.isNullOrEmpty(val)) {
            return new URL(val, baseURI).href;
        }
        let match = tocDom.baseURI.match(/(\/indexlist\/\d+)/);
        return match != null ? new URL(`${match[1]}/${page}/`, baseURI).href : null;
    }

    async fetchChapter(url) {
        let dom = (await HttpClient.wrapFetch(url)).responseXML;
        let nextPageUrl = _69shuTwParser.decryptChapterIntoDom(dom, url);
        let content = dom.querySelector("#nr1");

        // Handle multi-page chapters (e.g. "下一頁" / "_2" sub-pages)
        let visited = new Set([url]);
        while (content != null && !util.isNullOrEmpty(nextPageUrl) && !visited.has(nextPageUrl)) {
            visited.add(nextPageUrl);
            await util.sleep(this.minimumThrottle);
            let nextDom = (await HttpClient.wrapFetch(nextPageUrl)).responseXML;
            nextPageUrl = _69shuTwParser.decryptChapterIntoDom(nextDom, nextPageUrl);
            let nextContent = nextDom.querySelector("#nr1");
            if (nextContent != null) {
                util.moveChildElements(nextContent, content);
            }
        }
        return dom;
    }

    static decryptChapterIntoDom(dom, currentUrl) {
        let bytes = _69shuTwParser.decryptPagePayload(dom);
        if (bytes == null) {
            return null;
        }
        let jsonStr = new TextDecoder("utf-8").decode(bytes);
        let data;
        try {
            data = JSON.parse(jsonStr);
        } catch {
            return null;
        }

        let html = "";
        if (Array.isArray(data?.c) && Array.isArray(data?.o)) {
            for (let idx of data.o) {
                html += data.c[idx] || "";
            }
        }

        let nr1 = dom.querySelector("#nr1");
        if (nr1 != null && !util.isNullOrEmpty(html)) {
            let clean = util.sanitize(html);
            nr1.innerHTML = "";
            util.moveChildElements(clean.body, nr1);
        }

        // Check if data.n points to another page of the same chapter
        let nextBtnText = dom.querySelector("#pb_next")?.textContent?.trim() ?? "";
        if (!util.isNullOrEmpty(data?.n) && (nextBtnText.includes("下一頁") || nextBtnText.includes("下一页"))) {
            return new URL(data.n, currentUrl).href;
        }
        return null;
    }

    static decryptPagePayload(dom) {
        for (let script of dom.querySelectorAll("script")) {
            let code = script.textContent ?? "";
            if (!code.includes(".join('')") || !code.includes("getAttribute(")) {
                continue;
            }
            let elMatch = code.match(/document\.getElementById\(["']([^"']+)["']\)/);
            let attrMatch = code.match(/\.getAttribute\(["'](data-[^"']+)["']\)/);
            let chunksMatch = code.match(/\+\s*(\[[^\]]+\])\.join\(''\)/);
            if (elMatch == null || attrMatch == null || chunksMatch == null) {
                continue;
            }

            let el = dom.getElementById(elMatch[1]);
            if (el == null) {
                continue;
            }

            let part1 = el.getAttribute(attrMatch[1]) || "";
            let chunks;
            try {
                chunks = JSON.parse(chunksMatch[1]);
            } catch {
                continue;
            }
            let ciphertext = part1 + chunks.join("");
            let decrypted = _69shuTwParser.runCipher(code, ciphertext);
            if (decrypted != null) {
                return decrypted;
            }
        }
        return null;
    }

    static runCipher(code, ciphertext) {
        // Cipher 5: Custom-alphabet base64 + reverse bytes + XOR key + ((i*mul+add)&255)
        let alphaMatch = code.match(/"([A-Za-z0-9+/]{10,})"\s*\+\s*"([A-Za-z0-9+/]{10,})"/);
        if (alphaMatch != null) {
            let alphabet = alphaMatch[1] + alphaMatch[2];
            let key = _69shuTwParser.extractKeyArray(code);
            let linMatch = code.match(/\*\s*(\d+)\s*\+\s*(\d+)\)\s*&\s*255/);
            if (key == null || linMatch == null) {
                return null;
            }
            let mul = parseInt(linMatch[1], 10);
            let add = parseInt(linMatch[2], 10);
            let raw = _69shuTwParser.decodeCustomBase64(ciphertext, alphabet);
            let out = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; ++i) {
                let b = raw[raw.length - 1 - i];
                out[i] = b ^ key[i % key.length] ^ ((i * mul + add) & 255);
            }
            return out;
        }

        // Cipher 4: Base64 + LCG stream cipher + subtract offset
        if (code.includes("Math.imul")) {
            let seedMatch = code.match(/=\s*(\d+)\s*>>>\s*0/);
            let mulMatch = code.match(/Math\.imul\([^,]+,\s*(\d+)\)/);
            let incMatch = code.match(/\+\s*(\d+)\)\s*>>>\s*0/);
            let subMatch = code.match(/-\s*(\d+)\s*\+\s*256\)\s*&\s*255/);
            if (seedMatch == null || mulMatch == null || incMatch == null || subMatch == null) {
                return null;
            }
            let state = parseInt(seedMatch[1], 10) >>> 0;
            let a = parseInt(mulMatch[1], 10);
            let c = parseInt(incMatch[1], 10);
            let sub = parseInt(subMatch[1], 10);
            let raw = atob(ciphertext);
            let out = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; ++i) {
                state = (Math.imul(state, a) + c) >>> 0;
                out[i] = ((raw.charCodeAt(i) ^ ((state >>> 16) & 255)) - sub + 256) & 255;
            }
            return out;
        }

        // Cipher 3: Base64 + RC4
        if (code.includes("<256;")) {
            let key = _69shuTwParser.extractKeyArray(code);
            if (key == null) {
                return null;
            }
            let raw = atob(ciphertext);
            let s = new Uint8Array(256);
            for (let i = 0; i < 256; ++i) {
                s[i] = i;
            }
            let j = 0;
            for (let i = 0; i < 256; ++i) {
                j = (j + s[i] + key[i % key.length]) & 255;
                let tmp = s[i];
                s[i] = s[j];
                s[j] = tmp;
            }
            let out = new Uint8Array(raw.length);
            let x = 0;
            j = 0;
            for (let i = 0; i < raw.length; ++i) {
                x = (x + 1) & 255;
                j = (j + s[x]) & 255;
                let tmp = s[x];
                s[x] = s[j];
                s[j] = tmp;
                out[i] = raw.charCodeAt(i) ^ s[(s[x] + s[j]) & 255];
            }
            return out;
        }

        // Cipher 1: Reverse-Base64 + Right-Rotate + Rotating-Key XOR
        let rotMatch = code.match(/>>>\s*(\d+)\)\s*\|\s*\([^)]+<<\s*(\d+)/);
        if (rotMatch != null && code.includes(".reverse().join('')")) {
            let key = _69shuTwParser.extractKeyArray(code);
            if (key == null) {
                return null;
            }
            let r = parseInt(rotMatch[1], 10);
            let l = parseInt(rotMatch[2], 10);
            let raw = atob(ciphertext.split("").reverse().join(""));
            let out = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; ++i) {
                let b = raw.charCodeAt(i);
                b = ((b >>> r) | (b << l)) & 255;
                out[i] = b ^ key[i % key.length];
            }
            return out;
        }

        // Cipher 2: Base64 + CBC-Feedback XOR
        let ivMatch = code.match(/atob\([^)]+\)\s*,\s*_[a-zA-Z0-9_]+\s*=\s*(\d+)\s*,/);
        let cbcMulMatch = code.match(/\*\s*(\d+)\s*\+\s*_[a-zA-Z0-9_]+\)\s*&\s*255/);
        if (ivMatch != null && cbcMulMatch != null) {
            let key = _69shuTwParser.extractKeyArray(code);
            if (key == null) {
                return null;
            }
            let prev = parseInt(ivMatch[1], 10);
            let mul = parseInt(cbcMulMatch[1], 10);
            let raw = atob(ciphertext);
            let out = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; ++i) {
                let c = raw.charCodeAt(i);
                out[i] = c ^ key[i % key.length] ^ ((i * mul + prev) & 255);
                prev = c;
            }
            return out;
        }

        return null;
    }

    static extractKeyArray(code) {
        let match = code.match(/=\s*\[((?:\(\d+\s*[\^+-]\s*\d+\)\s*,?\s*)+)\]/);
        if (match == null) {
            return null;
        }
        let key = [];
        for (let expr of match[1].matchAll(/\((\d+)\s*([\^+-])\s*(\d+)\)/g)) {
            let a = parseInt(expr[1], 10);
            let op = expr[2];
            let b = parseInt(expr[3], 10);
            if (op === "^") {
                key.push(a ^ b);
            } else if (op === "+") {
                key.push(a + b);
            } else {
                key.push(a - b);
            }
        }
        return key.length > 0 ? key : null;
    }

    static decodeCustomBase64(str, alphabet) {
        let bytes = [];
        let i = 0;
        while (i < str.length) {
            let a = alphabet.indexOf(str.charAt(i++));
            let b = alphabet.indexOf(str.charAt(i++));
            let c = str.charAt(i++);
            let d = str.charAt(i++);
            let ci = c === "=" ? -1 : alphabet.indexOf(c);
            let di = d === "=" ? -1 : alphabet.indexOf(d);
            let n = (a << 18) | (b << 12) | ((ci < 0 ? 0 : ci) << 6) | (di < 0 ? 0 : di);
            bytes.push((n >>> 16) & 255);
            if (ci >= 0) {
                bytes.push((n >>> 8) & 255);
            }
            if (di >= 0) {
                bytes.push(n & 255);
            }
        }
        return bytes;
    }

    static bytesToLatin1(bytes) {
        let s = "";
        for (let i = 0; i < bytes.length; ++i) {
            s += String.fromCharCode(bytes[i]);
        }
        return s;
    }

    findContent(dom) {
        return dom.querySelector("#nr1");
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".bookinfo .info h1, .info h1");
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelector(".bookinfo .info p a[href^='/author/'], .info p:nth-child(2) a");
        return authorLabel?.textContent?.trim() ?? super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll(".bookinfo .info p a[href^='/fenlei/']")];
        let tags = [...dom.querySelectorAll(".book-tags a")];
        return [...new Set([...genres, ...tags].map(e => e.textContent.trim()).filter(Boolean))].join(", ");
    }

    extractDescription(dom) {
        return dom.querySelector(".intro p, .intro")?.textContent?.trim() ?? "";
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll(".intro p")];
    }

    findChapterTitle(dom) {
        let titleEl = dom.querySelector("#nr_title");
        if (titleEl == null) {
            return null;
        }
        return titleEl.textContent.replace(/\(\d+\s*\/\s*\d+\)\s*$/, "").trim();
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".bookinfo")
            ?? dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            ?? null;
    }
}
