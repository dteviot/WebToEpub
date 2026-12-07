// Ai generated + Gemini
"use strict";

parserFactory.register("novelshaven.com", () => new NovelshavenParser());

class NovelshavenParser extends Parser { // eslint-disable-line no-unused-vars
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom) {
        let rsc = NovelshavenParser.extractRscStream(dom);
        let metaProps = NovelshavenParser.extractJsonValueAfterMarker(rsc, "{\"metadata\":{", 0);
        let chaptersArray = NovelshavenParser.extractJsonValueAfterMarker(rsc, "\"chapters\":[", "\"chapters\":".length);

        if (Array.isArray(chaptersArray) && chaptersArray.length > 0) {
            let hasSubscription = /"hasActiveSubscription"\s*:\s*true/.test(rsc);
            let slug = metaProps?.metadata?.slug;
            let baseSeriesPath = slug
                ? `/series/${slug}`
                : new URL(dom.baseURI).pathname.replace(/\/+$/, "");

            let chapters = [];
            for (let item of chaptersArray) {
                let ch = item;
                if (typeof ch === "string" && ch.endsWith(":firstChapter")) {
                    ch = metaProps?.firstChapter;
                }
                if (ch == null || typeof ch !== "object" || ch.chapter_num == null) {
                    continue;
                }
                let sourceUrl = new URL(`${baseSeriesPath}/chapter-${ch.chapter_num}`, dom.baseURI).href;
                let title = ch.title?.trim()
                    ? `Chapter ${ch.chapter_num}: ${ch.title.trim()}`
                    : `Chapter ${ch.chapter_num}`;
                chapters.push({
                    sourceUrl: sourceUrl,
                    title: title,
                    isIncludeable: !ch.is_premium || hasSubscription
                });
            }
            if (chapters.length > 0) {
                return chapters;
            }
        }

        // Fallback to links rendered in the initial DOM
        let seen = new Set();
        return [...dom.querySelectorAll("a[href*='/chapter-']")]
            .filter(a => {
                if (a.textContent.trim().toLowerCase() === "start reading") {
                    return false;
                }
                if (seen.has(a.href)) {
                    return false;
                }
                seen.add(a.href);
                return true;
            })
            .map(a => util.hyperLinkToChapter(a));
    }

    findContent(dom) {
        return dom.querySelector("article");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1");
    }

    extractAuthor(dom) {
        let meta = NovelshavenParser.extractMetadata(dom);
        if (!util.isNullOrEmpty(meta?.author)) {
            return meta.author.trim();
        }
        return super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let meta = NovelshavenParser.extractMetadata(dom);
        if (meta == null) {
            return "";
        }
        let genres = (meta.series_genres ?? []).map(g => g?.genres?.name).filter(Boolean);
        let tags = (meta.series_tags ?? []).map(t => t?.tags?.name).filter(Boolean);
        return [...new Set([...genres, ...tags])].join(", ");
    }

    extractDescription(dom) {
        let description = super.extractDescription(dom);
        if (!util.isNullOrEmpty(description?.trim())) {
            return description.trim();
        }
        let meta = NovelshavenParser.extractMetadata(dom);
        if (!util.isNullOrEmpty(meta?.synopsis) && !/^\$[0-9a-f]+$/i.test(meta.synopsis.trim())) {
            return meta.synopsis.trim();
        }
        return "";
    }

    findCoverImageUrl(dom) {
        let meta = NovelshavenParser.extractMetadata(dom);
        if (!util.isNullOrEmpty(meta?.cover_url)) {
            return meta.cover_url;
        }
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content") ?? null;
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div[id$='-content-synopsis'] > div")];
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, "button, svg");
        for (let div of [...element.querySelectorAll("div[id^='paragraph-']")]) {
            let p = element.ownerDocument.createElement("p");
            util.moveChildElements(div, p);
            div.replaceWith(p);
        }
        super.removeUnwantedElementsFromContentElement(element);
    }

    static extractRscStream(dom) {
        let chunks = [];
        for (let script of dom.querySelectorAll("script")) {
            let text = script.textContent ?? "";
            let marker = ".rsc.push(";
            let start = text.indexOf(marker);
            if (start === -1) {
                continue;
            }
            let end = text.lastIndexOf(")");
            if (end <= start + marker.length) {
                continue;
            }
            try {
                let decoded = JSON.parse(text.slice(start + marker.length, end));
                if (typeof decoded === "string") {
                    chunks.push(decoded);
                }
            } catch {
                // ignore non-string or malformed RSC chunks
            }
        }
        return chunks.join("");
    }

    static extractJsonValueAfterMarker(text, marker, offset) {
        let idx = text.indexOf(marker);
        if (idx === -1) {
            return null;
        }
        let start = idx + offset;
        let openChar = text[start];
        let closeChar = openChar === "{" ? "}" : (openChar === "[" ? "]" : null);
        if (closeChar == null) {
            return null;
        }

        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let i = start; i < text.length; ++i) {
            let ch = text[i];
            if (inString) {
                if (escaped) {
                    escaped = false;
                } else if (ch === "\\") {
                    escaped = true;
                } else if (ch === "\"") {
                    inString = false;
                }
            } else if (ch === "\"") {
                inString = true;
            } else if (ch === openChar) {
                ++depth;
            } else if (ch === closeChar) {
                --depth;
                if (depth === 0) {
                    try {
                        return JSON.parse(text.slice(start, i + 1));
                    } catch {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    static extractMetadata(dom) {
        let rsc = NovelshavenParser.extractRscStream(dom);
        let props = NovelshavenParser.extractJsonValueAfterMarker(rsc, "{\"metadata\":{", 0);
        return props?.metadata ?? null;
    }
}
