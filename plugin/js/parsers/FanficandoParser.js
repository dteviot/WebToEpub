// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("fanficando.com", () => new FanficandoParser());

class FanficandoParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.origin = "https://www.fanficando.com";
        this.apiBase = "https://api.fanficando.com";
        this.storyId = null;
        this.storyMeta = null;
    }

    extractStoryId(url) {
        let parsed = new URL(url);
        let match = parsed.pathname.match(/\/(?:story|historia|stories|historias)\/([^/?#]+)/i);
        return match ? decodeURIComponent(match[1]) : null;
    }

    async loadEpubMetaInfo(dom) {
        let parsed = new URL(dom.baseURI);
        this.origin = parsed.origin;
        this.storyId = this.extractStoryId(dom.baseURI);
        if (!this.storyId) {
            return;
        }
        let url = `${this.apiBase}/api/stories/${encodeURIComponent(this.storyId)}`;
        let data = (await HttpClient.fetchJson(url)).json;
        this.storyMeta = data?.story || data || null;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        if (!this.storyId) {
            this.origin = new URL(dom.baseURI).origin;
            this.storyId = this.extractStoryId(dom.baseURI);
        }
        if (!this.storyId) {
            return [];
        }

        let allChapters = [];
        let page = 1;
        let totalPages = 1;
        let limit = 100;

        do {
            let url = `${this.apiBase}/api/stories/${encodeURIComponent(this.storyId)}/chapters?page=${page}&limit=${limit}`;
            let data = (await HttpClient.fetchJson(url)).json;
            let batch = data?.chapters || data?.data || (Array.isArray(data) ? data : []);
            allChapters.push(...batch);
            totalPages = Math.max(1, Number(data?.pagination?.pages) || 1);
            if (chapterUrlsUI && batch.length > 0) {
                chapterUrlsUI.showTocProgress(batch.map((ch, idx) => this.mapChapter(ch, idx)));
            }
            page++;
            if (page <= totalPages) {
                await this.rateLimitDelay();
            }
        } while (page <= totalPages);

        return allChapters
            .slice()
            .sort((a, b) => (a.chapterNumber ?? a.chapter_number ?? 0) - (b.chapterNumber ?? b.chapter_number ?? 0))
            .map((ch, idx) => this.mapChapter(ch, idx));
    }

    mapChapter(ch, idx) {
        let num = ch.chapterNumber ?? ch.chapter_number ?? (idx + 1);
        let title = (ch.title || "").trim() || `Capítulo ${num}`;
        return {
            sourceUrl: `${this.origin}/story/${encodeURIComponent(this.storyId)}/chapter/${encodeURIComponent(num)}`,
            title: title
        };
    }

    async fetchChapter(url) {
        let parsed = new URL(url);
        let match = parsed.pathname.match(/\/(?:story|historia)\/([^/]+)\/(?:chapter|capitulo)\/([^/?#]+)/i);
        let storyId = match ? decodeURIComponent(match[1]) : this.storyId;
        let chapterNum = match ? decodeURIComponent(match[2]) : "1";
        let apiUrl = `${this.apiBase}/api/stories/${encodeURIComponent(storyId)}/chapters/${encodeURIComponent(chapterNum)}`;
        let data = (await HttpClient.fetchJson(apiUrl)).json;
        let chapter = data?.chapter || data || {};

        let newDoc = Parser.makeEmptyDocForContent(url);
        let title = (chapter.title || "").trim() || `Capítulo ${chapterNum}`;
        let h1 = newDoc.dom.createElement("h1");
        h1.textContent = title;
        newDoc.content.appendChild(h1);

        let noteBefore = chapter.showAuthorNoteBefore || chapter.show_author_note_before
            ? (chapter.authorNoteBefore || chapter.author_note_before)
            : null;
        if (noteBefore) {
            let noteDiv = newDoc.dom.createElement("div");
            noteDiv.className = "author-note";
            let sanitizedBefore = util.sanitize(noteBefore);
            util.moveChildElements(sanitizedBefore.body, noteDiv);
            newDoc.content.appendChild(noteDiv);
        }

        if (chapter.content) {
            let sanitized = util.sanitize(chapter.content);
            util.moveChildElements(sanitized.body, newDoc.content);
        }

        let noteAfter = chapter.showAuthorNoteAfter || chapter.show_author_note_after
            ? (chapter.authorNoteAfter || chapter.author_note_after)
            : null;
        if (noteAfter) {
            let noteDiv = newDoc.dom.createElement("div");
            noteDiv.className = "author-note";
            let sanitizedAfter = util.sanitize(noteAfter);
            util.moveChildElements(sanitizedAfter.body, noteDiv);
            newDoc.content.appendChild(noteDiv);
        }

        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, ".fic-poison, script, style");
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return this.storyMeta?.title || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.storyMeta?.author?.name
            || this.storyMeta?.author_name
            || super.extractAuthor(dom);
    }

    extractLanguage() {
        return this.storyMeta?.language || "pt-BR";
    }

    extractDescription() {
        return (this.storyMeta?.synopsis || this.storyMeta?.description || "").trim();
    }

    extractSubject() {
        let tags = [];
        if (this.storyMeta?.category) {
            let cat = typeof this.storyMeta.category === "string"
                ? this.storyMeta.category
                : this.storyMeta.category.name;
            if (cat) {
                tags.push(cat);
            }
        }
        if (Array.isArray(this.storyMeta?.tags)) {
            for (let t of this.storyMeta.tags) {
                let name = typeof t === "string" ? t : t?.name;
                if (name) {
                    tags.push(name);
                }
            }
        }
        return tags.join(", ");
    }

    findCoverImageUrl() {
        return this.storyMeta?.cover_url || this.storyMeta?.cover || null;
    }
}
