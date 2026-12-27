// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("xnovel.app", () => new XnovelParser());

class XnovelParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom) {
        let base = new URL(dom.baseURI);
        let idMatch = base.pathname.match(/^\/(\d+)(?:-|$)/);
        if (idMatch) {
            let chapters = await this.fetchChaptersViaGraphql(base.origin, idMatch[1]);
            if (chapters.length > 0) {
                return chapters;
            }
        }
        return this.extractChaptersFromDom(dom);
    }

    async fetchChaptersViaGraphql(origin, novelId) {
        let query = "query get_AllnovelChapterList($N_id: String!) { get_AllnovelChapterList(N_id: $N_id) { data { ch_id ch_index ch_title ChPath } } }";
        try {
            let res = (await HttpClient.fetchJson(`${origin}/n2/`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: query,
                    variables: { N_id: String(novelId) }
                })
            })).json;
            let items = res?.data?.get_AllnovelChapterList;
            if (!Array.isArray(items) || items.length === 0) {
                return [];
            }
            return items
                .map(item => item?.data)
                .filter(d => d && d.ChPath)
                .sort((a, b) => (a.ch_index ?? 0) - (b.ch_index ?? 0))
                .map(d => ({
                    sourceUrl: new URL(d.ChPath, origin).href,
                    title: (d.ch_title || `Chapter ${d.ch_index}`).trim()
                }));
        } catch {
            return [];
        }
    }

    extractChaptersFromDom(dom) {
        let base = new URL(dom.baseURI);
        let novelPath = base.pathname.replace(/\/$/, "");
        let allLinks = [...dom.querySelectorAll("a[href]")];
        let seen = new Set();
        let chapters = [];

        for (let a of allLinks) {
            let hrefAttr = a.getAttribute("href") || "";
            if (!hrefAttr.startsWith(`${novelPath}/`)) {
                continue;
            }
            if (seen.has(a.href)) {
                continue;
            }
            seen.add(a.href);
            let title = a.textContent.trim();
            if (!title || /^read\s+now$/i.test(title) || /^start\s+reading$/i.test(title)) {
                let slug = hrefAttr.slice(novelPath.length + 1).replace(/^\d+-/, "");
                title = slug.replace(/-/g, " ");
            }
            chapters.push({
                sourceUrl: a.href,
                title: title
            });
        }

        if (chapters.length > 1) {
            let firstNum = this.extractChapterNumber(chapters[0].sourceUrl);
            let lastNum = this.extractChapterNumber(chapters[chapters.length - 1].sourceUrl);
            if (firstNum !== null && lastNum !== null && firstNum > lastNum) {
                chapters.reverse();
            }
        }
        return chapters;
    }

    extractChapterNumber(url) {
        let match = url.match(/chapter-(\d+)/i);
        return match ? parseInt(match[1], 10) : null;
    }

    findContent(dom) {
        let blocks = [...dom.querySelectorAll(".novel-content-area")];
        if (blocks.length === 0) {
            return dom.querySelector("article, main");
        }
        let container = dom.createElement("div");
        for (let block of blocks) {
            container.appendChild(block.cloneNode(true));
        }
        return container;
    }

    extractTitleImpl(dom) {
        return dom.querySelector("h1")
            || dom.querySelector("meta[property='og:title']")?.getAttribute("content");
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1, h2")
            || dom.querySelector("meta[property='og:title']")?.getAttribute("content");
    }

    extractDescription(dom) {
        return dom.querySelector("meta[property='og:description']")?.getAttribute("content") || "";
    }

    findCoverImageUrl(dom) {
        let ogImage = dom.querySelector("meta[property='og:image']")?.getAttribute("content");
        if (ogImage) {
            return new URL(ogImage, dom.baseURI).href;
        }
        let coverImg = dom.querySelector("img[src*='/media/ncov/']");
        if (coverImg?.src) {
            return coverImg.src;
        }
        return util.getFirstImgSrc(dom, "main") || null;
    }
}
