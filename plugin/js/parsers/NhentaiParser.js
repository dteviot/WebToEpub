// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("nhentai.net", () => new NhentaiParser());

class NhentaiParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
        this.galleryId = null;
        this.galleryData = null;
        this.pagePaths = new Map();
    }

    extractGalleryId(url) {
        let match = url.match(/\/g\/(\d+)/);
        return match ? match[1] : null;
    }

    async loadEpubMetaInfo(dom) {
        this.galleryId = this.extractGalleryId(dom.baseURI);
        if (!this.galleryId) {
            return;
        }
        let apiUrl = `https://nhentai.net/api/v2/galleries/${this.galleryId}`;
        this.galleryData = (await HttpClient.fetchJson(apiUrl)).json;
    }

    async getChapterUrls(dom) {
        if (!this.galleryData) {
            await this.loadEpubMetaInfo(dom);
        }
        let pages = this.galleryData?.pages || [];
        this.pagePaths.clear();
        return pages.map((page, idx) => {
            let num = page.number ?? (idx + 1);
            let sourceUrl = `https://nhentai.net/g/${this.galleryId}/${num}/`;
            if (page.path) {
                this.pagePaths.set(sourceUrl, page.path);
            }
            return {
                sourceUrl: sourceUrl,
                title: `Page ${num}`
            };
        });
    }

    async fetchChapter(url) {
        let pagePath = this.pagePaths.get(url);
        if (!pagePath) {
            let match = url.match(/\/g\/(\d+)\/(\d+)/);
            if (match) {
                let gid = match[1];
                let pageNum = parseInt(match[2], 10);
                if (!this.galleryData || String(this.galleryId) !== gid) {
                    this.galleryId = gid;
                    this.galleryData = (await HttpClient.fetchJson(`https://nhentai.net/api/v2/galleries/${gid}`)).json;
                }
                let page = (this.galleryData?.pages || []).find(p => p.number === pageNum)
                    || this.galleryData?.pages?.[pageNum - 1];
                pagePath = page?.path;
            }
        }

        let newDoc = Parser.makeEmptyDocForContent(url);
        if (pagePath) {
            let img = newDoc.dom.createElement("img");
            img.src = `https://i.nhentai.net/${pagePath.replace(/^\//, "")}`;
            newDoc.content.appendChild(img);
        }
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        let t = this.galleryData?.title;
        if (t) {
            return t.english || t.pretty || t.japanese;
        }
        return dom.querySelector("h1.title") || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        let tags = this.galleryData?.tags || [];
        let artists = tags.filter(t => t.type === "artist").map(t => t.name);
        if (artists.length > 0) {
            return artists.join(", ");
        }
        return super.extractAuthor(dom);
    }

    extractSubject() {
        let tags = this.galleryData?.tags || [];
        return tags.filter(t => t.type === "tag").map(t => t.name).join(", ");
    }

    findCoverImageUrl() {
        let coverPath = this.galleryData?.cover?.path || this.galleryData?.thumbnail?.path;
        if (!coverPath) {
            return null;
        }
        return `https://t.nhentai.net/${coverPath.replace(/^\//, "")}`;
    }
}
