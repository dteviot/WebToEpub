// Ai generated Gemini 3.1 Pro
"use strict";

parserFactory.register("novelbin.xyz", () => new NovelbinXyzParser());

class NovelbinXyzParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.novelSlug = null;
        this.novelData = null;
        this.chapterIdByIndex = new Map();
    }

    async setRefererRule() {
        await HttpClient.setDeclarativeNetRequestRules([{
            id: 1,
            priority: 1,
            action: {
                type: "modifyHeaders",
                requestHeaders: [
                    { header: "referer", operation: "set", value: "https://novelbin.xyz/" },
                    { header: "origin", operation: "set", value: "https://novelbin.xyz" }
                ]
            },
            condition: {
                urlFilter: "boxnovela.b-cdn.net",
                resourceTypes: ["xmlhttprequest", "other"]
            }
        }]);
    }

    extractSlug(url) {
        let parsed = new URL(url);
        let parts = parsed.pathname.split("/").filter(Boolean);
        if ((parts[0] === "novel" || parts[0] === "read") && parts[1]) {
            return parts[1];
        }
        return parts[0] || null;
    }

    async loadEpubMetaInfo(dom) {
        await this.setRefererRule();
        this.novelSlug = this.extractSlug(dom.baseURI);
        if (!this.novelSlug) {
            return;
        }
        let url = `https://boxnovela.b-cdn.net/novel/${encodeURIComponent(this.novelSlug)}.json`;
        this.novelData = (await HttpClient.fetchJson(url)).json;
    }

    async getChapterUrls(dom) {
        if (!this.novelData) {
            await this.loadEpubMetaInfo(dom);
        }
        let novelId = this.novelData?.id;
        if (novelId === undefined || novelId === null) {
            return [];
        }
        let url = `https://boxnovela.b-cdn.net/chapters/${encodeURIComponent(novelId)}.json`;
        let chapters = (await HttpClient.fetchJson(url)).json || [];
        this.chapterIdByIndex.clear();
        return chapters.map((ch, idx) => {
            let chId = ch.id ?? ch.index ?? idx;
            let num = (ch.index ?? idx) + 1;
            this.chapterIdByIndex.set(String(num), chId);
            return {
                sourceUrl: `https://novelbin.xyz/read/${encodeURIComponent(this.novelSlug)}/chapter-${num}`,
                title: ch.title || `Chapter ${num}`
            };
        });
    }

    async fetchChapter(url) {
        await this.setRefererRule();
        let match = url.match(/\/read\/([^/]+)\/chapter-(\d+)/);
        let slug = match ? decodeURIComponent(match[1]) : this.novelSlug;
        let num = match ? match[2] : "1";
        if (!this.novelData && slug) {
            this.novelSlug = slug;
            let metaUrl = `https://boxnovela.b-cdn.net/novel/${encodeURIComponent(slug)}.json`;
            this.novelData = (await HttpClient.fetchJson(metaUrl)).json;
        }
        let novelId = this.novelData?.id;
        let chId = this.chapterIdByIndex.has(num)
            ? this.chapterIdByIndex.get(num)
            : Math.max(0, parseInt(num, 10) - 1);

        let readUrl = `https://boxnovela.b-cdn.net/read/${encodeURIComponent(novelId)}/${encodeURIComponent(chId)}.json`;
        let data = (await HttpClient.fetchJson(readUrl)).json;

        let newDoc = Parser.makeEmptyDocForContent(url);
        if (data?.title) {
            let h1 = newDoc.dom.createElement("h1");
            h1.textContent = data.title;
            newDoc.content.appendChild(h1);
        }
        let sanitized = util.sanitize(data?.content || "");
        util.moveChildElements(sanitized.body, newDoc.content);
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return this.novelData?.title || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.novelData?.author || super.extractAuthor(dom);
    }

    extractDescription() {
        return this.novelData?.description || "";
    }

    getInformationEpubItemChildNodes(dom) {
        let makeHeading = (text) => {
            let p = dom.createElement("p");
            let b = dom.createElement("b");
            b.textContent = text;
            p.appendChild(b);
            return p;
        };

        let info = [];

        let description = this.extractDescription().trim();
        if (description) {
            info.push(makeHeading("Synopsis"));
            for (let line of description.split(/\r?\n+/).map(l => l.trim()).filter(Boolean)) {
                let p = dom.createElement("p");
                p.textContent = line;
                info.push(p);
            }
        }

        let genres = Array.isArray(this.novelData?.genres)
            ? this.novelData.genres.map(g => String(g).trim()).filter(Boolean)
            : [];
        if (genres.length > 0) {
            info.push(makeHeading("Genre"));
            let genreP = dom.createElement("p");
            genres.forEach((genre, index) => {
                let a = dom.createElement("a");
                let slug = genre.toLowerCase().replace(/\s+/g, "-");
                a.setAttribute("href", `https://novelbin.xyz/genre/${encodeURIComponent(slug)}`);
                a.textContent = genre;
                genreP.appendChild(a);
                if (index < genres.length - 1) {
                    genreP.appendChild(dom.createTextNode(", "));
                }
            });
            info.push(genreP);
        }

        let status = (this.novelData?.status || "").trim();
        if (status) {
            info.push(makeHeading("Status"));
            let statusP = dom.createElement("p");
            statusP.textContent = status;
            info.push(statusP);
        }

        return info;
    }

    extractSubject() {
        let genres = this.novelData?.genres;
        return Array.isArray(genres) ? genres.join(", ") : "";
    }

    findCoverImageUrl() {
        let cover = this.novelData?.cover || this.novelData?.cover_url;
        if (!cover) {
            return null;
        }
        return cover.startsWith("http")
            ? cover.replace(/^https?:\/\/api\.boxnovela\.com/, "https://boxnovela.b-cdn.net")
            : `https://boxnovela.b-cdn.net/${cover.replace(/^\//, "")}`;
    }
}
