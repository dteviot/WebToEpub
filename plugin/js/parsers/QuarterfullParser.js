// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("quarterfull.io", () => new QuarterfullParser());

class QuarterfullParser extends Parser {
    static API_BASE = "https://api.quarterfull.io/api/v1";

    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.novelData = null;
        this.editionLocale = null;
    }

    extractNovelHashId(urlString) {
        let url = new URL(urlString);
        let match = url.pathname.match(/\/novel\/([^/?#]+)/i);
        if (match) {
            return decodeURIComponent(match[1]);
        }
        throw new Error(`Could not extract novel ID from URL: ${urlString}`);
    }

    extractChapterParams(urlString) {
        let url = new URL(urlString);
        let match = url.pathname.match(/\/novel\/([^/?#]+)\/chapter\/([^/?#]+)/i);
        if (!match) {
            return null;
        }
        return {
            novelHashId: decodeURIComponent(match[1]),
            chapterHashId: decodeURIComponent(match[2]),
            editionLocale: url.searchParams.get("edition_locale") || this.editionLocale
        };
    }

    async fetchApiJson(path) {
        let options = {
            method: "GET",
            credentials: "include",
            headers: {
                "Accept": "application/json"
            }
        };
        return (await HttpClient.fetchJson(`${QuarterfullParser.API_BASE}${path}`, options)).json;
    }

    async loadEpubMetaInfo(dom) {
        let url = new URL(dom.baseURI);
        this.editionLocale = url.searchParams.get("edition_locale") || null;
        let hashId = this.extractNovelHashId(dom.baseURI);
        let params = new URLSearchParams();
        if (this.editionLocale) {
            params.set("edition_locale", this.editionLocale);
        }
        let query = params.toString() ? `?${params.toString()}` : "";
        this.novelData = await this.fetchApiJson(`/novels/${encodeURIComponent(hashId)}${query}`);
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        if (!this.novelData) {
            await this.loadEpubMetaInfo(dom);
        }
        let novelHashId = this.novelData?.hash_id || this.extractNovelHashId(dom.baseURI);
        let locale = this.editionLocale || this.novelData?.edition_locale || null;

        let chapters = [];
        let cursor = null;
        let seenCursors = new Set();
        let hasMore = true;

        while (hasMore) {
            let params = new URLSearchParams({ order: "asc", limit: "100" });
            if (cursor) {
                params.set("cursor", cursor);
            }
            if (locale) {
                params.set("edition_locale", locale);
            }
            let data = await this.fetchApiJson(`/novels/${encodeURIComponent(novelHashId)}/chapters?${params.toString()}`);
            let items = Array.isArray(data?.items) ? data.items : [];
            let partial = items
                .filter(ch => ch?.hash_id)
                .map(ch => {
                    let chUrl = new URL(`https://quarterfull.io/novel/${encodeURIComponent(novelHashId)}/chapter/${encodeURIComponent(ch.hash_id)}`);
                    if (locale) {
                        chUrl.searchParams.set("edition_locale", locale);
                    }
                    let isFree = ch.is_published !== false
                        && !ch.is_premium
                        && !ch.requires_subscription;
                    return {
                        sourceUrl: chUrl.href,
                        title: ch.title?.trim() || `Chapter ${ch.chapter_num}`,
                        isIncludeable: isFree
                    };
                });
            if (chapterUrlsUI && partial.length > 0) {
                chapterUrlsUI.showTocProgress(partial);
            }
            chapters.push(...partial);

            let nextCursor = data?.next_cursor || null;
            if (!nextCursor || seenCursors.has(nextCursor) || items.length === 0) {
                break;
            }
            seenCursors.add(nextCursor);
            cursor = nextCursor;
        }
        return chapters;
    }

    async fetchChapter(url) {
        let params = this.extractChapterParams(url);
        if (!params) {
            throw new Error(`Invalid Quarterfull chapter URL: ${url}`);
        }
        let { novelHashId, chapterHashId, editionLocale } = params;
        let query = editionLocale ? `?edition_locale=${encodeURIComponent(editionLocale)}` : "";
        let data = await this.fetchApiJson(
            `/novels/${encodeURIComponent(novelHashId)}/chapters/${encodeURIComponent(chapterHashId)}${query}`
        );
        if (!data) {
            throw new Error(`No chapter data returned for ${url}`);
        }
        return QuarterfullParser.buildChapter(data, url);
    }

    static buildChapter(data, url) {
        let hasImages = Array.isArray(data.images) && data.images.length > 0;
        if (!data.viewer_body && !data.content && !hasImages) {
            let reason = data.reading_access?.required_action || "locked or requires subscription";
            throw new Error(`Chapter "${data.title || data.chapter_num}" is unavailable (${reason}).`);
        }

        let newDoc = Parser.makeEmptyDocForContent(url);
        let titleText = (data.title || "").trim();
        if (titleText) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = titleText;
            newDoc.content.appendChild(heading);
        }

        if (data.viewer_body) {
            let sanitized = util.sanitize(data.viewer_body);
            util.moveChildElements(sanitized.body, newDoc.content);
        } else if (data.content) {
            let text = data.content.replace(/\u00A0/g, " ");
            Parser.addTextToChapterContent(newDoc, text);
        }

        if (hasImages) {
            for (let imgData of data.images) {
                let src = typeof imgData === "string" ? imgData : (imgData?.url || imgData?.image_url);
                if (src) {
                    let img = newDoc.dom.createElement("img");
                    img.src = src;
                    newDoc.content.appendChild(img);
                }
            }
        }
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.novelData?.title || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.novelData?.author?.pen_name?.trim() || super.extractAuthor(dom);
    }

    extractSubject() {
        let parts = [
            this.novelData?.category?.name || this.novelData?.genre,
            this.novelData?.subcategory?.name,
            ...(Array.isArray(this.novelData?.keywords) ? this.novelData.keywords : [])
        ].map(s => (typeof s === "string" ? s.trim() : "")).filter(Boolean);
        return [...new Set(parts)].join(", ");
    }

    extractDescription() {
        return (this.novelData?.description || this.novelData?.short_description || "").trim();
    }

    findCoverImageUrl() {
        return this.novelData?.cover_image_url || null;
    }
}
