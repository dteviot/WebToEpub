// Ai generated + Gemini
"use strict";

parserFactory.register("lotusscribe.com", () => new LotusscribeParser());

class LotusscribeParser extends Parser { // eslint-disable-line no-unused-vars
    constructor() {
        super();
        this.minimumThrottle = 1000;
        this.pageProps = null;
    }

    async loadEpubMetaInfo(dom) {
        await this.ensurePageProps(dom);
    }

    async ensurePageProps(dom) {
        let currentSlug = new URL(dom.baseURI).pathname.match(/^\/novel\/([^/]+)/)?.[1];
        if (this.pageProps != null && (!currentSlug || this.pageProps?.novel?.novel_title_slug === currentSlug)) {
            return this.pageProps;
        }

        let props = LotusscribeParser.parsePageProps(dom);
        // Next.js client-side navigation leaves stale __NEXT_DATA__ from the previous page
        if (currentSlug && props?.novel?.novel_title_slug !== currentSlug) {
            let freshDom = (await HttpClient.wrapFetch(dom.baseURI)).responseXML;
            props = LotusscribeParser.parsePageProps(freshDom) ?? props;
        }
        this.pageProps = props;
        return this.pageProps;
    }

    async getChapterUrls(dom) {
        let pageProps = await this.ensurePageProps(dom);
        let slug = pageProps?.novel?.novel_title_slug
            ?? new URL(dom.baseURI).pathname.match(/^\/novel\/([^/]+)/)?.[1];

        let paidByChapterNo = new Map();
        let parsedChapters = [];
        let rawList = pageProps?.novel_content ?? pageProps?.novel_chapters;
        if (typeof rawList === "string") {
            try {
                let parsed = JSON.parse(rawList);
                if (Array.isArray(parsed)) {
                    parsedChapters = parsed;
                    for (let ch of parsed) {
                        if (ch?.chapter_no != null) {
                            paidByChapterNo.set(String(ch.chapter_no), Boolean(ch.paid));
                        }
                    }
                }
            } catch {
                // ignore malformed chapter metadata
            }
        }

        let novelPrefix = slug ? `/novel/${slug}/` : "/novel/";
        let seen = new Set();
        let links = [];
        for (let a of dom.querySelectorAll(`a[href^='${novelPrefix}']`)) {
            let pathname = new URL(a.href).pathname;
            if (pathname === novelPrefix || pathname === novelPrefix.replace(/\/$/, "")) {
                continue;
            }
            let title = a.textContent.replace(/\s+/g, " ").trim();
            if (util.isNullOrEmpty(title) || title.toLowerCase() === "start reading") {
                continue;
            }
            if (seen.has(a.href)) {
                continue;
            }
            seen.add(a.href);
            links.push({ href: a.href, pathname: pathname, title: title });
        }

        return links.map((item, idx) => {
            let isPaid = false;
            if (links.length === parsedChapters.length && parsedChapters[idx] != null) {
                isPaid = Boolean(parsedChapters[idx].paid);
            } else {
                let chNoMatch = item.pathname.slice(novelPrefix.length).match(/^(\d+)(?:-|\/|$)/);
                isPaid = chNoMatch != null && paidByChapterNo.get(chNoMatch[1]) === true;
            }
            return {
                sourceUrl: item.href,
                title: item.title,
                isIncludeable: !isPaid
            };
        });
    }

    findContent(dom) {
        return dom.querySelector("div.reader-content");
    }

    extractTitleImpl(dom) {
        let title = this.getNovelData(dom)?.novel_title;
        return !util.isNullOrEmpty(title) ? title : dom.querySelector("h1");
    }

    extractAuthor(dom) {
        let author = this.getNovelData(dom)?.author;
        return !util.isNullOrEmpty(author) ? author.trim() : super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let novel = this.getNovelData(dom);
        if (novel == null) {
            return "";
        }
        let items = [novel.genre, novel.tags]
            .filter(Boolean)
            .flatMap(s => s.split(","))
            .map(s => s.trim())
            .filter(Boolean);
        return [...new Set(items)].join(", ");
    }

    extractDescription(dom) {
        let synopsis = this.getNovelData(dom)?.synopsis;
        if (!util.isNullOrEmpty(synopsis)) {
            return util.sanitize(synopsis).body.textContent.trim();
        }
        return dom.querySelector("meta[name='description']")?.getAttribute("content")?.trim() ?? "";
    }

    findCoverImageUrl(dom) {
        let cover = this.getNovelData(dom)?.image_path;
        if (!util.isNullOrEmpty(cover)) {
            return cover;
        }
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content") ?? null;
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1");
    }

    getNovelData(dom) {
        return (this.pageProps ?? LotusscribeParser.parsePageProps(dom))?.novel ?? null;
    }

    static parsePageProps(dom) {
        let script = dom.querySelector("script#__NEXT_DATA__");
        if (script == null) {
            return null;
        }
        try {
            return JSON.parse(script.textContent)?.props?.pageProps ?? null;
        } catch {
            return null;
        }
    }
}
