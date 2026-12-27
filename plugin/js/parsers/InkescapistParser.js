// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("inkescapist.github.io", () => new InkescapistParser());

class InkescapistParser extends Parser {
    constructor() {
        super();
        this.bookData = null;
        this.bookId = null;
    }

    extractBookId(url) {
        let match = url.match(/#\/book\/([^/?#]+)/);
        return match ? decodeURIComponent(match[1]) : null;
    }

    async fetchBookJson(bookId) {
        let rawUrl = `https://raw.githubusercontent.com/InkEscapist/ink-escapism/main/books/${encodeURIComponent(bookId)}.json`;
        try {
            return (await HttpClient.fetchJson(rawUrl)).json;
        } catch {
            let cdnUrl = `https://cdn.jsdelivr.net/gh/InkEscapist/ink-escapism@main/books/${encodeURIComponent(bookId)}.json`;
            return (await HttpClient.fetchJson(cdnUrl)).json;
        }
    }

    async loadEpubMetaInfo(dom) {
        this.bookId = this.extractBookId(dom.baseURI);
        if (this.bookId) {
            this.bookData = await this.fetchBookJson(this.bookId);
        }
    }

    async getChapterUrls(dom) {
        if (!this.bookData) {
            await this.loadEpubMetaInfo(dom);
        }
        let chapters = this.bookData?.chapters || [];
        return chapters.map((ch, idx) => ({
            sourceUrl: `https://inkescapist.github.io/ink-escapism/#/book/${encodeURIComponent(this.bookId)}/chapter/${idx}`,
            title: ch.title || `Chapter ${idx + 1}`
        }));
    }

    async fetchChapter(url) {
        let match = url.match(/\/chapter\/(\d+)$/);
        let idx = match ? parseInt(match[1], 10) : 0;
        if (!this.bookData) {
            let bookId = this.extractBookId(url);
            if (bookId) {
                this.bookId = bookId;
                this.bookData = await this.fetchBookJson(bookId);
            }
        }
        let ch = this.bookData?.chapters?.[idx];
        let newDoc = Parser.makeEmptyDocForContent(url);
        let h1 = newDoc.dom.createElement("h1");
        h1.textContent = ch?.title || `Chapter ${idx + 1}`;
        newDoc.content.appendChild(h1);
        if (ch?.content) {
            Parser.addTextToChapterContent(newDoc, ch.content);
        }
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.bookData?.title || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.bookData?.author || super.extractAuthor(dom);
    }

    extractLanguage(dom) {
        return this.bookData?.language || super.extractLanguage(dom);
    }

    extractDescription() {
        return this.bookData?.synopsis || "";
    }

    extractSubject() {
        let tags = this.bookData?.frontTags;
        return Array.isArray(tags) ? tags.join(", ") : "";
    }

    findCoverImageUrl() {
        return this.bookData?.cover || null;
    }
}
