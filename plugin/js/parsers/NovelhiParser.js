"use strict";

parserFactory.register("novelhi.com", () => new NovelhiParser());

class NovelhiParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async fetchChapter(url) {
        let dom = (await HttpClient.wrapFetch(url)).responseXML;
        let target = this.findContent(dom);
        let path = dom.querySelector("#chapterContentPath")?.getAttribute("value");
        let token = dom.querySelector("#chapterContentToken")?.getAttribute("value");
        if (!target || !path || !token) {
            return dom;
        }
        let contentUrl = new URL(path, url);
        contentUrl.searchParams.set("token", token);
        let fetchOptions = {
            method: "GET",
            credentials: "include",
            headers: {
                "X-Requested-With": "XMLHttpRequest"
            }
        };
        let response = (await HttpClient.fetchJson(contentUrl.href, fetchOptions)).json;
        if (!response || (response.code !== 200 && response.code !== "200") || !response.data) {
            throw new Error(`Failed to load chapter content from ${contentUrl.href}`);
        }
        let data = response.data;
        let contentHtml = (typeof data === "string") ? data : (data.content || "");
        let parsed = util.sanitize(contentHtml);
        while (target.firstChild) {
            target.removeChild(target.firstChild);
        }
        util.moveChildElements(parsed.body, target);
        if (typeof data === "object" && data.fontObfuscation) {
            NovelhiParser.deobfuscateElement(target);
        }
        return dom;
    }

    static deobfuscateElement(element) {
        let walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
            node.nodeValue = NovelhiParser.deobfuscateText(node.nodeValue);
            node = walker.nextNode();
        }
    }

    static deobfuscateText(text) {
        return text.replace(/[A-Za-z0-9]/g, ch => {
            let code = ch.charCodeAt(0);
            if (code >= 65 && code <= 90) {
                return String.fromCharCode(((code - 65 + 13) % 26) + 65);
            }
            if (code >= 97 && code <= 122) {
                return String.fromCharCode(((code - 97 + 13) % 26) + 97);
            }
            return String.fromCharCode(((code - 48 + 5) % 10) + 48);
        });
    }

    async getChapterUrls(dom) {
        let tocUrl = dom.querySelector("div.bookChapter a.fr").href;
        let tocDom = (await HttpClient.wrapFetch(tocUrl)).responseXML;
        return [...tocDom.querySelectorAll("div.dirList a")]
            .map(a => NovelhiParser.LinkToChapter(a));
    }

    static LinkToChapter(link) {
        return {
            sourceUrl: link.href,
            title: link.querySelector("span").textContent
        };
    }

    findContent(dom) {
        return dom.querySelector("#readcontent #showReading");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("div.tit h1");
    }

    findChapterTitle(dom) {
        return dom.querySelector("#readcontent .book_title h1");
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.bookCover");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.intro_txt")];
    }

    cleanInformationNode(node) {
        util.removeChildElementsMatchingSelector(node, "a");        
        return node;
    }    
}
