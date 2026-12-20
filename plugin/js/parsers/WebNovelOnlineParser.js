
"use strict";

parserFactory.register("webnovelonline.com", () => new WebNovelOnlineParser());

class WebNovelOnlineParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.novelData = null;
        this.chapterApiMap = new Map();
    }

    extractSlug(urlString) {
        let segments = new URL(urlString).pathname.split("/").filter(Boolean);
        let novelIndex = segments.indexOf("novel");
        if (novelIndex !== -1 && segments[novelIndex + 1]) {
            return segments[novelIndex + 1];
        }
        return segments[segments.length - 1];
    }

    async fetchApiJson(path) {
        let url = `https://api.novelbuddy.me${path}`;
        return (await HttpClient.fetchJson(url, {
            headers: { Accept: "application/json" }
        })).json;
    }

    async resolveNovelId(slug) {
        let normalized = slug.trim().toLowerCase();
        if (/^[a-zA-Z0-9]{8}$/.test(slug.trim())) {
            return slug.trim();
        }
        let query = normalized.replace(/-/g, " ");
        let searchJson = await this.fetchApiJson(`/titles/search?q=${encodeURIComponent(query)}&limit=5`);
        let items = searchJson?.data?.items ?? [];
        let match = items.find(item => item.slug?.toLowerCase() === normalized)
            || items.find(item => item.name?.toLowerCase() === query)
            || items.find(item => item.name?.toLowerCase().includes(query))
            || items[0];
        if (!match?.id) {
            throw new Error(`Novel not found for slug: ${slug}`);
        }
        return match.id;
    }

    async loadEpubMetaInfo(dom) {
        let slug = this.extractSlug(dom.baseURI);
        let novelId = await this.resolveNovelId(slug);
        let detailJson = await this.fetchApiJson(`/titles/${encodeURIComponent(novelId)}`);
        this.novelData = detailJson?.data?.title ?? null;
        if (!this.novelData) {
            throw new Error(`Novel detail not found for ID: ${novelId}`);
        }
    }

    async getChapterUrls(dom) {
        if (!this.novelData) {
            await this.loadEpubMetaInfo(dom);
        }
        let novelId = this.novelData.id;
        let novelSlug = this.novelData.slug || this.extractSlug(dom.baseURI);
        let json = await this.fetchApiJson(`/titles/${encodeURIComponent(novelId)}/chapters`);
        let chapters = [...(json?.data?.chapters ?? [])];
        chapters.sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
        this.chapterApiMap.clear();
        return chapters.map(ch => {
            let sourceUrl = `https://webnovelonline.com/novel/${encodeURIComponent(novelSlug)}/${encodeURIComponent(ch.slug || ch.id)}`;
            let apiUrl = `https://api.novelbuddy.me/titles/${encodeURIComponent(novelId)}/chapters/${encodeURIComponent(ch.id)}`;
            this.chapterApiMap.set(sourceUrl, apiUrl);
            return {
                sourceUrl,
                title: ch.name
            };
        });
    }

    async fetchChapter(url) {
        let apiUrl = this.chapterApiMap.get(url) || url;
        let json = (await HttpClient.fetchJson(apiUrl, {
            headers: { Accept: "application/json" }
        })).json;
        let chapter = json?.data?.chapter ?? {};
        return this.buildContentHtml(chapter, url);
    }

    buildContentHtml(chapter, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        if (chapter.name) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = chapter.name;
            newDoc.content.appendChild(heading);
        }
        let content = this.cleanChapterText(chapter.content || "");
        if (/<(p|div|br)\b/i.test(content)) {
            let sanitized = util.sanitize(content);
            util.moveChildElements(sanitized.body, newDoc.content);
        } else {
            Parser.addTextToChapterContent(newDoc, content);
        }
        return newDoc.dom;
    }

    cleanChapterText(text) {
        return text
            .replace(/Find authorized novels in Webnovel.*?faster updates, better experience.*?Please click www\.webnovel\.com for visiting\./gi, "")
            .replace(/Please go to.*?to read the latest chapter for free/gi, "")
            .replace(/If you discover any errors.*?please let us know/gi, "")
            .trim();
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.novelData?.name || dom.querySelector("h1");
    }

    extractAuthor(dom) {
        let authors = [...new Set(
            (this.novelData?.authors ?? [])
                .map(a => a.name?.trim())
                .filter(Boolean)
        )];
        return authors.length > 0 ? authors.join(", ") : super.extractAuthor(dom);
    }

    extractSubject() {
        let names = [
            ...(this.novelData?.genres ?? []).map(g => g.name?.trim()),
            ...(this.novelData?.tags ?? []).map(t => t.name?.trim())
        ].filter(Boolean);
        return [...new Set(names)].join(", ");
    }

    extractDescription() {
        if (!this.novelData?.summary) {
            return "";
        }
        return util.sanitize(this.novelData.summary).body.textContent.trim();
    }

    findCoverImageUrl() {
        return this.novelData?.cover || null;
    }
}
