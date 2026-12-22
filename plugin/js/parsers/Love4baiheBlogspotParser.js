// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("love4baihe.blogspot.com", () => new Love4baiheBlogspotParser());

class Love4baiheBlogspotParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let seriesLabel = this.extractTitleImpl(dom)?.textContent?.trim();
        if (!seriesLabel) {
            return [];
        }
        let origin = new URL(dom.baseURI).origin;
        let currentNorm = util.normalizeUrlForCompare(dom.baseURI);
        let chapters = [];
        let seen = new Set([currentNorm]);
        let startIndex = 1;
        let hasMore = true;

        while (hasMore) {
            let feedUrl = `${origin}/feeds/posts/summary/-/${encodeURIComponent(seriesLabel)}?alt=json&max-results=150&start-index=${startIndex}`;
            let data = (await HttpClient.fetchJson(feedUrl)).json;
            let feed = data?.feed ?? {};
            let totalResults = parseInt(feed.openSearch$totalResults?.$t ?? "0", 10);
            let entries = feed.entry ?? [];
            if (entries.length === 0) {
                break;
            }
            let partial = [];
            for (let entry of entries) {
                let altLink = (entry.link ?? []).find(l => l.rel === "alternate")?.href;
                if (!altLink) {
                    continue;
                }
                let norm = util.normalizeUrlForCompare(altLink);
                if (seen.has(norm)) {
                    continue;
                }
                seen.add(norm);
                let title = entry.title?.$t?.trim() || "Chapter";
                partial.push({ sourceUrl: altLink, title });
            }
            if (chapterUrlsUI && partial.length > 0) {
                chapterUrlsUI.showTocProgress(partial);
            }
            chapters.push(...partial);
            startIndex += entries.length;
            if (totalResults > 0 && startIndex > totalResults) {
                hasMore = false;
            }
        }
        return chapters.reverse();
    }

    async fetchChapter(url) {
        let dom = await super.fetchChapter(url);
        let rawEl = dom.querySelector("#zeist-raw-data");
        if (rawEl) {
            let rawHtml = (rawEl.value || rawEl.textContent || "").trim();
            let sanitized = util.sanitize(rawHtml);
            if (rawEl.getAttribute("data-hide-first-image") === "true") {
                let firstImg = sanitized.body.querySelector("img");
                if (firstImg) {
                    let sep = firstImg.closest(".separator");
                    firstImg.remove();
                    if (sep && !sep.textContent.trim() && !sep.querySelector("img")) {
                        sep.remove();
                    }
                }
            }
            sanitized.body.querySelectorAll("[style]").forEach(el => el.removeAttribute("style"));
            let container = dom.createElement("div");
            container.id = "zeist-novel-reader";
            container.className = "novel-view-container";
            util.moveChildElements(sanitized.body, container);
            dom.body.appendChild(container);
        }
        return dom;
    }

    findContent(dom) {
        return dom.querySelector("#zeist-novel-reader, .novel-view-container, .post-body");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1[itemprop='name'], h1.post-title, h3.post-title");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1[itemprop='name'], h1.post-title");
    }

    extractSubject(dom) {
        let tags = [...dom.querySelectorAll("a[rel='tag']")]
            .map(a => a.textContent.trim())
            .filter(Boolean);
        return [...new Set(tags)].join(", ");
    }

    extractDescription(dom) {
        return dom.querySelector("meta[property='og:description']")?.content?.trim() || super.extractDescription(dom);
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("meta[property='og:image']")?.content || null;
    }
}
