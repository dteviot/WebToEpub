// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("novelsworld.org", () => new NovelsworldParser());

class NovelsworldParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom) {
        let chapters = this.extractChaptersFromNextFlight(dom);
        if (chapters.length === 0) {
            let freshDom = (await HttpClient.wrapFetch(dom.baseURI)).responseXML;
            chapters = this.extractChaptersFromNextFlight(freshDom);
        }
        if (chapters.length > 0) {
            return chapters;
        }
        let links = [...dom.querySelectorAll("a[href*='/chapter-']")];
        let seen = new Set();
        let result = [];
        for (let a of links) {
            if (!a.href || seen.has(a.href)) {
                continue;
            }
            seen.add(a.href);
            result.push(util.hyperLinkToChapter(a));
        }
        return result.reverse();
    }

    extractChaptersFromNextFlight(dom) {
        let base = new URL(dom.baseURI);
        let basePath = base.pathname.replace(/\/$/, "");
        let scripts = [...dom.querySelectorAll("script")];
        let re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
        for (let script of scripts) {
            let text = script.textContent || "";
            if (!text.includes("chapters") || !text.includes("isLocked")) {
                continue;
            }
            let candidates = [];
            re.lastIndex = 0;
            let match;
            while ((match = re.exec(text)) !== null) {
                try {
                    candidates.push(JSON.parse("\"" + match[1] + "\""));
                } catch {
                    // ignore malformed flight chunk
                }
            }
            if (candidates.length === 0) {
                candidates.push(text);
            }

            for (let decoded of candidates) {
                let idx = decoded.indexOf("\"chapters\":[");
                if (idx === -1) {
                    continue;
                }
                let arrStart = decoded.indexOf("[", idx);
                let arrJson = this.extractBalancedArray(decoded, arrStart);
                if (!arrJson) {
                    continue;
                }
                try {
                    let list = JSON.parse(arrJson);
                    if (Array.isArray(list) && list.length > 0 && list[0].slug) {
                        return list
                            .slice()
                            .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
                            .map(ch => {
                                let rawTitle = (ch.title || "").trim();
                                let title;
                                if (!rawTitle) {
                                    title = `Chapter ${ch.number}`;
                                } else if (/^chapter\s+\d+/i.test(rawTitle)) {
                                    title = rawTitle;
                                } else {
                                    title = `Chapter ${ch.number}: ${rawTitle}`;
                                }
                                return {
                                    sourceUrl: `${base.origin}${basePath}/${ch.slug}`,
                                    title: title,
                                    isIncludeable: !ch.isLocked && !ch.patreonGatingId
                                };
                            });
                    }
                } catch {
                    // continue searching other script chunks
                }
            }
        }
        return [];
    }

    extractBalancedArray(str, startIdx) {
        if (startIdx < 0 || str[startIdx] !== "[") {
            return null;
        }
        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let i = startIdx; i < str.length; i++) {
            let ch = str[i];
            if (escaped) {
                escaped = false;
                continue;
            }
            if (ch === "\\" && inString) {
                escaped = true;
                continue;
            }
            if (ch === "\"") {
                inString = !inString;
                continue;
            }
            if (!inString) {
                if (ch === "[") {
                    depth++;
                } else if (ch === "]") {
                    depth--;
                    if (depth === 0) {
                        return str.slice(startIdx, i + 1);
                    }
                }
            }
        }
        return null;
    }

    findContent(dom) {
        return dom.querySelector("main article > div.max-w-none")
            || dom.querySelector("article > div.max-w-none")
            || dom.querySelector("main article")
            || dom.querySelector("article");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1");
    }

    findChapterTitle(dom) {
        return dom.querySelector("article header h1")
            || [...dom.querySelectorAll("h1")].find(h => /chapter/i.test(h.textContent))
            || dom.querySelector("h1");
    }

    findCoverImageUrl(dom) {
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || util.getFirstImgSrc(dom, "main")
            || null;
    }

    extractDescription(dom) {
        return dom.querySelector("meta[property='og:description']")?.getAttribute("content") || "";
    }
}
