"use strict";

parserFactory.register("tapread.com", () => new TapreadParser());

class TapreadParser extends Parser {
    static API_BASE = "https://api-web.tapread.com/ks";

    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.bookData = null;
    }

    extractBookId(urlString) {
        let url = new URL(urlString);
        let path = url.pathname;
        let match = path.match(/\/detail\/(?:.*?-)?(\d+)(?:\.html)?$/i)
            || path.match(/\/book\/(?:detail|index)\/(\d+)/i);
        if (match) {
            return match[1];
        }
        let paramId = url.searchParams.get("book_id") || url.searchParams.get("id");
        if (paramId && /^\d+$/.test(paramId)) {
            return paramId;
        }
        let segments = path.split("/").filter(Boolean);
        for (let i = segments.length - 1; i >= 0; i--) {
            let numMatch = segments[i].match(/(\d+)/);
            if (numMatch) {
                return numMatch[1];
            }
        }
        throw new Error(`Could not extract book ID from URL: ${urlString}`);
    }

    static decodeBase64Utf8(encoded) {
        if (!encoded) {
            return "";
        }
        let base64 = encoded.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
        let pad = base64.length % 4;
        if (pad !== 0) {
            base64 += "=".repeat(4 - pad);
        }
        let binary = atob(base64);
        let bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder("utf-8").decode(bytes);
    }

    async fetchApiJson(path) {
        let options = {
            method: "GET",
            credentials: "include",
            headers: {
                "Accept": "application/json"
            }
        };
        return (await HttpClient.fetchJson(`${TapreadParser.API_BASE}${path}`, options)).json;
    }

    async loadEpubMetaInfo(dom) {
        let bookId = this.extractBookId(dom.baseURI);
        let json = await this.fetchApiJson(`/book/detail?id=${encodeURIComponent(bookId)}`);
        this.bookData = json?.data ?? null;
    }

    async getChapterUrls(dom) {
        let bookId = this.bookData?.id || this.extractBookId(dom.baseURI);
        let json = await this.fetchApiJson(`/book/chapters?book_id=${encodeURIComponent(bookId)}`);
        let list = json?.data?.List ?? [];
        return list.map(ch => ({
            sourceUrl: `https://www.tapread.com/book/index/${encodeURIComponent(bookId)}/${encodeURIComponent(ch.id)}`,
            title: ch.title?.trim() || `Chapter ${ch.index}`,
            isIncludeable: String(ch.charge) === "0"
        }));
    }

    async fetchChapter(url) {
        let parts = new URL(url).pathname.split("/").filter(Boolean);
        let chapterId = parts.pop();
        let bookId = parts.pop();
        let json = await this.fetchApiJson(
            `/book/chapter/detail?book_id=${encodeURIComponent(bookId)}&chapter_id=${encodeURIComponent(chapterId)}`
        );
        let data = json?.data;
        if (!data) {
            throw new Error(`No chapter data returned for ${url}`);
        }
        return TapreadParser.buildChapter(data, url);
    }

    static buildChapter(data, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        if (data.chapter_title) {
            let header = newDoc.dom.createElement("h1");
            header.textContent = data.chapter_title.trim();
            newDoc.content.appendChild(header);
        }
        let text = TapreadParser.decodeBase64Utf8(data.content);
        Parser.addTextToChapterContent(newDoc, text);
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.bookData?.title || dom.querySelector("h1.book-title, div.book-name") || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.bookData?.author?.trim()
            || dom.querySelector("div.author > span.name")?.textContent?.trim()
            || super.extractAuthor(dom);
    }

    extractSubject() {
        let tags = [
            this.bookData?.category1_name,
            ...(Array.isArray(this.bookData?.book_tag_list) ? this.bookData.book_tag_list : [])
        ].map(t => (typeof t === "string" ? t.trim() : "")).filter(Boolean);
        return [...new Set(tags)].join(", ");
    }

    extractDescription(dom) {
        if (this.bookData?.intro) {
            return this.bookData.intro.trim();
        }
        return dom.querySelector("div.synopsis p.desc")?.textContent?.trim() || "";
    }

    findCoverImageUrl(dom) {
        return this.bookData?.image_link || util.getFirstImgSrc(dom, "div.book-img");
    }
}
