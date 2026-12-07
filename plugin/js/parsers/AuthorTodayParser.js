// Ai generated + Gemini
"use strict";

parserFactory.register("author.today", () => new AuthorTodayParser());

class AuthorTodayParser extends Parser { // eslint-disable-line no-unused-vars
    constructor() {
        super();
        this.minimumThrottle = 1500;
        this.userId = "";
    }

    async loadEpubMetaInfo(dom) {
        this.userId = AuthorTodayParser.extractUserId(dom);
    }

    async getChapterUrls(dom) {
        this.userId = AuthorTodayParser.extractUserId(dom);

        // On /work/<id>, unlocked chapters have <a> links inside .table-of-content
        let tocLinks = [...dom.querySelectorAll(".table-of-content a[href*='/reader/']")];
        if (tocLinks.length > 0) {
            return tocLinks.map(a => ({
                sourceUrl: a.href,
                title: a.textContent.trim()
            }));
        }

        // Fallback for short stories or when started directly on /reader/<id>
        let workId = new URL(dom.baseURI).pathname.match(/\/(?:work|reader)\/(\d+)/)?.[1];
        if (workId == null) {
            return [];
        }

        let readerDom = dom;
        if (!new URL(dom.baseURI).pathname.startsWith("/reader/")) {
            let readerUrl = new URL(`/reader/${workId}`, dom.baseURI).href;
            readerDom = (await HttpClient.wrapFetch(readerUrl)).responseXML;
            let readerUserId = AuthorTodayParser.extractUserId(readerDom);
            if (!util.isNullOrEmpty(readerUserId)) {
                this.userId = readerUserId;
            }
        }

        let chapters = AuthorTodayParser.extractReaderChapters(readerDom);
        return chapters.map(c => ({
            sourceUrl: new URL(`/reader/${workId}/${c.id}`, dom.baseURI).href,
            title: c.title?.trim() || `Chapter ${c.id}`
        }));
    }

    async fetchChapter(url) {
        let match = new URL(url).pathname.match(/\/reader\/(\d+)\/(\d+)/);
        if (match == null) {
            throw new Error(`Unable to parse work/chapter id from URL: ${url}`);
        }
        let workId = match[1];
        let chapterId = match[2];
        let apiUrl = new URL(`/reader/${workId}/chapter?id=${chapterId}`, url).href;

        let res = await HttpClient.fetchJson(apiUrl, {
            headers: {
                "X-Requested-With": "XMLHttpRequest"
            }
        });

        let json = res.json;
        if (!json?.isSuccessful || json?.data?.text == null) {
            let msg = json?.messages?.[0] || "Failed to load chapter text";
            throw new Error(`author.today error for ${url}: ${msg}`);
        }

        let rawText = json.data.text;
        let secret = res.response?.headers?.get("Reader-Secret");
        let html = !util.isNullOrEmpty(secret)
            ? AuthorTodayParser.decryptChapterText(rawText, secret, this.userId)
            : rawText;

        let newDoc = Parser.makeEmptyDocForContent(url);
        let clean = util.sanitize(html);
        util.moveChildElements(clean.body, newDoc.content);
        return newDoc.dom;
    }

    static decryptChapterText(rawText, secret, userId) {
        let key = secret.split("").reverse().join("") + "@_@" + (userId ?? "");
        let chars = new Array(rawText.length);
        for (let i = 0; i < rawText.length; ++i) {
            chars[i] = String.fromCharCode(rawText.charCodeAt(i) ^ key.charCodeAt(i % key.length));
        }
        return chars.join("");
    }

    static extractUserId(dom) {
        for (let script of dom.querySelectorAll("script")) {
            let text = script.textContent ?? "";
            if (!text.includes("app.setOptions")) {
                continue;
            }
            let match = text.match(/userId\s*:\s*(\d+|"[^"]*"|'[^']*'|null)/);
            if (match != null && match[1] !== "null") {
                return match[1].replace(/^['"]|['"]$/g, "");
            }
        }
        return "";
    }

    static extractReaderChapters(dom) {
        for (let script of dom.querySelectorAll("script")) {
            let text = script.textContent ?? "";
            if (!text.includes("readerIndex") || !text.includes("chapters:")) {
                continue;
            }
            let json = util.locateAndExtractJson(text, "chapters:");
            if (Array.isArray(json)) {
                return json;
            }
        }
        return [];
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    findChapterTitle(dom, webPage) {
        return webPage?.title ?? null;
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1.book-title, h1");
    }

    extractAuthor(dom) {
        let authors = [...dom.querySelectorAll(".book-authors a, span[itemprop='author'] a")]
            .map(a => a.textContent.trim())
            .filter(Boolean);
        return authors.length > 0 ? authors.join(", ") : super.extractAuthor(dom);
    }

    extractLanguage() {
        return "ru";
    }

    extractSubject(dom) {
        let items = [...dom.querySelectorAll(".book-genres a, .tags a")]
            .map(a => a.textContent.trim())
            .filter(Boolean);
        return [...new Set(items)].join(", ");
    }

    extractDescription(dom) {
        return dom.querySelector(".annotation, .rich-content")?.textContent?.trim() ?? "";
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll(".annotation, .rich-content")];
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, ".book-cover")
            ?? dom.querySelector("img.cover-image")?.src
            ?? dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            ?? null;
    }
}
