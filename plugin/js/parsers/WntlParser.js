// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("wntl.net", () => new WntlParser());

class WntlParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.novelId = null;
        this.novelMeta = null;
        this.chapterFiles = new Map();
    }

    extractNovelId(url) {
        let parsed = new URL(url);
        let parts = parsed.pathname.split("/").filter(Boolean);
        if ((parts[0] === "read" || parts[0] === "series" || parts[0] === "novel" || parts[0] === "novels") && parts[1]) {
            return decodeURIComponent(parts[1]);
        }
        return parts[0] || null;
    }

    async loadEpubMetaInfo(dom) {
        this.novelId = this.extractNovelId(dom.baseURI);
        if (!this.novelId) {
            return;
        }
        let data = (await HttpClient.fetchJson("https://wntl.net/api/novels")).json;
        let novels = data?.novels || [];
        this.novelMeta = novels.find(n => String(n.id) === String(this.novelId)) || null;
    }

    async getChapterUrls(dom) {
        if (!this.novelId) {
            this.novelId = this.extractNovelId(dom.baseURI);
        }
        let url = `https://wntl.net/api/chapters/${encodeURIComponent(this.novelId)}`;
        let data = (await HttpClient.fetchJson(url)).json;
        let chapters = data?.chapters || [];
        this.chapterFiles.clear();
        return chapters
            .slice()
            .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
            .map(ch => {
                if (ch.file) {
                    this.chapterFiles.set(String(ch.id), ch.file);
                }
                return {
                    sourceUrl: `https://wntl.net/read/${encodeURIComponent(this.novelId)}/${encodeURIComponent(ch.id)}`,
                    title: ch.title || `Chapter ${ch.number ?? ch.id}`,
                    isIncludeable: !ch.isLocked && !ch.locked && !ch.isPremium && ch.status !== "locked"
                };
            });
    }

    async fetchChapter(url) {
        let parsed = new URL(url);
        let parts = parsed.pathname.split("/").filter(Boolean);
        let novelId = decodeURIComponent(parts[1] || this.novelId || "");
        let chapterId = decodeURIComponent(parts[2] || "");

        let file = this.chapterFiles.get(chapterId);
        let title = `Chapter ${chapterId}`;
        if (!file) {
            let metaUrl = `https://wntl.net/api/chapters/${encodeURIComponent(novelId)}/${encodeURIComponent(chapterId)}`;
            let meta = (await HttpClient.fetchJson(metaUrl)).json;
            file = meta?.chapter?.file || `${chapterId}.md`;
            if (meta?.chapter?.title) {
                title = meta.chapter.title;
            }
        }

        let contentUrl = `https://wntl.net/content/${encodeURIComponent(novelId)}/${encodeURIComponent(file)}`;
        let markdown = await HttpClient.fetchText(contentUrl);

        let newDoc = Parser.makeEmptyDocForContent(url);
        let h1 = newDoc.dom.createElement("h1");
        h1.textContent = title;
        newDoc.content.appendChild(h1);
        Parser.addTextToChapterContent(newDoc, markdown);
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.novelMeta?.title || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.novelMeta?.author || super.extractAuthor(dom);
    }

    extractDescription() {
        return this.novelMeta?.description || "";
    }

    findCoverImageUrl() {
        let cover = this.novelMeta?.cover;
        if (!cover) {
            return null;
        }
        return cover.startsWith("http") ? cover : `https://wntl.net${cover}`;
    }
}
