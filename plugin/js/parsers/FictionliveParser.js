// Ai generated + Gemini
"use strict";

parserFactory.register("fiction.live", () => new FictionliveParser());

class FictionliveParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.storyData = null;
        this.chapterTitles = new Map();
        this.specialBookmarkIds = new Set();
    }

    extractStoryId(urlString) {
        let url = new URL(urlString);
        let segments = url.pathname.split("/").filter(Boolean);
        // Expected formats:
        // /stories/<slug>/<storyId>[/<chapterSlug>/<chapterId>]
        // /books/<slug>/<storyId>[/...]
        // /stories/<storyId>
        if (segments.length >= 3) {
            return segments[2];
        }
        if (segments.length === 2) {
            return segments[1];
        }
        throw new Error(`Could not extract story ID from URL: ${urlString}`);
    }

    async loadEpubMetaInfo(dom) {
        let storyId = this.extractStoryId(dom.baseURI);
        let apiUrl = `https://fiction.live/api/node/${encodeURIComponent(storyId)}`;
        this.storyData = (await HttpClient.fetchJson(apiUrl)).json;
    }

    async getChapterUrls(dom) {
        if (!this.storyData) {
            await this.loadEpubMetaInfo(dom);
        }
        let storyId = this.storyData._id;
        let bookmarks = this.storyData.bm ?? [];
        let normalBookmarks = bookmarks
            .filter(bm => !bm.title?.startsWith("#special"))
            .sort((a, b) => a.ct - b.ct);
        let specialBookmarks = bookmarks
            .filter(bm => bm.title?.startsWith("#special"));

        const MAX_TIMESTAMP = 9999999999999998;
        let chapters = [];
        this.chapterTitles.clear();
        this.specialBookmarkIds = new Set(
            specialBookmarks.map(bm => bm.id).filter(Boolean)
        );

        let addChapter = (sourceUrl, title) => {
            this.chapterTitles.set(sourceUrl, title);
            chapters.push({ sourceUrl, title });
        };

        if (normalBookmarks.length === 0) {
            addChapter(
                `https://fiction.live/api/anonkun/chapters/${storyId}/0/${MAX_TIMESTAMP}`,
                this.storyData.t || "Chapter 1"
            );
        } else {
            if (!normalBookmarks[0].isFirst && normalBookmarks[0].ct > 0) {
                addChapter(
                    `https://fiction.live/api/anonkun/chapters/${storyId}/0/${normalBookmarks[0].ct - 1}`,
                    "Home"
                );
            }
            for (let i = 0; i < normalBookmarks.length; i++) {
                let bm = normalBookmarks[i];
                let start = (i === 0 && bm.isFirst) ? 0 : bm.ct;
                let end = (i + 1 < normalBookmarks.length)
                    ? (normalBookmarks[i + 1].ct - 1)
                    : MAX_TIMESTAMP;
                let title = bm.title?.trim() || `Chapter ${i + 1}`;
                addChapter(
                    `https://fiction.live/api/anonkun/chapters/${storyId}/${start}/${end}`,
                    title
                );
            }
        }

        for (let bm of specialBookmarks) {
            let title = bm.title.replace(/^#special\s*/i, "").trim() || "Appendix";
            addChapter(
                `https://fiction.live/api/anonkun/appendixChapter/${storyId}/${bm.id}`,
                title
            );
        }

        return chapters;
    }

    async fetchChapter(url) {
        let chunks = (await HttpClient.fetchJson(url)).json;
        if (!Array.isArray(chunks)) {
            chunks = chunks ? [chunks] : [];
        }
        chunks.sort((a, b) => (a.ct ?? 0) - (b.ct ?? 0));
        return this.buildChapter(chunks, url);
    }

    isAppendixChunk(chunk) {
        return Boolean(
            chunk?.t?.startsWith("#special")
            || (chunk?._id && this.specialBookmarkIds.has(chunk._id))
        );
    }

    buildChapter(chunks, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        let chapterTitle = this.chapterTitles.get(url);
        if (chapterTitle) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = chapterTitle;
            newDoc.content.appendChild(heading);
        }

        let isAppendix = url.includes("/appendixChapter/");
        for (let chunk of chunks) {
            if (!isAppendix && this.isAppendixChunk(chunk)) {
                continue;
            }
            if (chunk.nt === "chapter" && chunk.b) {
                let sanitized = util.sanitize(chunk.b);
                util.moveChildElements(sanitized.body, newDoc.content);
            } else if (chunk.nt === "choice") {
                this.appendChoiceBlock(newDoc, chunk);
            }
        }
        return newDoc.dom;
    }

    appendChoiceBlock(newDoc, chunk) {
        let choices = chunk.choices ?? [];
        if (!chunk.b && choices.length === 0) {
            return;
        }
        let blockquote = newDoc.dom.createElement("blockquote");
        if (chunk.b) {
            let promptP = newDoc.dom.createElement("p");
            let strong = newDoc.dom.createElement("strong");
            strong.textContent = chunk.b;
            promptP.appendChild(strong);
            blockquote.appendChild(promptP);
        }

        if (choices.length > 0) {
            let voteCounts = new Array(choices.length).fill(0);
            for (let voterChoices of Object.values(chunk.votes ?? {})) {
                let list = Array.isArray(voterChoices) ? voterChoices : [voterChoices];
                for (let idx of list) {
                    if (Number.isInteger(idx) && idx >= 0 && idx < voteCounts.length) {
                        voteCounts[idx]++;
                    }
                }
            }
            let xOutSet = new Set((chunk.xOut ?? []).map(String));
            let ul = newDoc.dom.createElement("ul");
            choices.forEach((choiceText, idx) => {
                let li = newDoc.dom.createElement("li");
                let label = `${choiceText} (${voteCounts[idx]} votes)`;
                if (xOutSet.has(String(idx))) {
                    let del = newDoc.dom.createElement("del");
                    del.textContent = label;
                    li.appendChild(del);
                } else {
                    li.textContent = label;
                }
                ul.appendChild(li);
            });
            blockquote.appendChild(ul);
        }

        newDoc.content.appendChild(blockquote);
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.storyData?.t || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        let authors = (this.storyData?.u ?? [])
            .map(user => user.n?.trim())
            .filter(Boolean);
        return authors.length > 0 ? authors.join(", ") : super.extractAuthor(dom);
    }

    extractSubject() {
        return (this.storyData?.ta ?? [])
            .map(tag => tag.trim())
            .filter(Boolean)
            .join(", ");
    }

    extractDescription() {
        let desc = this.storyData?.b || this.storyData?.d || "";
        if (!desc) {
            return "";
        }
        return util.sanitize(desc).body.textContent.trim();
    }

    findCoverImageUrl() {
        let images = this.storyData?.i;
        return (Array.isArray(images) && images.length > 0) ? images[0] : null;
    }
}
