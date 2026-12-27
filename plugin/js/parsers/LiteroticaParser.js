/*
  Parser for https://www.literotica.com
*/
"use strict";

parserFactory.register("literotica.com", () => new LiteroticaParser());

class LiteroticaParser extends Parser {
    async getChapterUrls(dom, chapterUrlsUI) {
        const section = new URL(dom.baseURI).pathname.split("/")[1];
        if (section === "s") {
            const story = LiteroticaParser.baseUrl(dom.baseURI);
            dom = await this.storyOverview(dom);
            const series = LiteroticaParser.seriesLink(dom);
            if (!series) {
                const title = this.findChapterTitle(dom)?.textContent
                    ?? LiteroticaParser.articleMetadata(dom)?.headline ?? dom.title;
                return [{sourceUrl: story, title}];
            }
            return this.seriesChapters(LiteroticaParser.baseUrl(series.href), null, chapterUrlsUI, story);
        }
        if (section === "series") {
            return this.seriesChapters(LiteroticaParser.baseUrl(dom.baseURI), dom, chapterUrlsUI);
        }
        return this.getChapterUrlsFromMultipleTocPages(
            dom,
            this.chaptersFromMemberPage,
            section === "top" ? this.getUrlOfTopTocPages : this.getUrlOfCategoryTocPages,
            chapterUrlsUI
        );
    }

    static baseUrl(url) {
        const base = new URL(url);
        if (base.hostname === "literotica.com") {
            base.hostname = "www.literotica.com";
        }
        base.protocol = "https:";
        return base.origin + base.pathname.replace(/\/$/, "");
    }

    async storyOverview(dom) {
        // Later pages may omit the series panel. Share page one between
        // metadata extraction and chapter discovery, never between page numbers.
        if (Number(util.getParamFromUrl(dom.baseURI, "page")) > 1 && !LiteroticaParser.seriesLink(dom)) {
            this.overviewCache ??= new FetchCache();
            return this.overviewCache.fetch(LiteroticaParser.baseUrl(dom.baseURI));
        }
        return dom;
    }

    addFirstPageUrlToWebPages(url, dom, chapters) {
        // Do not prepend a later page of a chapter that is already in the list.
        const base = LiteroticaParser.baseUrl(url);
        if (chapters.some(chapter => chapter.sourceUrl === base)) {
            return chapters;
        }
        return super.addFirstPageUrlToWebPages(url, dom, chapters);
    }

    static seriesLink(dom) {
        const links = [...dom.querySelectorAll("a[href*='/series/se/']")]
            .filter(a => LiteroticaParser.isSiteLink(a) && /^\/series\/se\/[^/]+\/?$/.test(a.pathname));
        return links.find(a => a.closest("[data-tab='tabpanel-series'], [class*='files__link']"))
            ?? links.find(a => !a.closest("footer, [itemprop='articleBody'], [class*='recommend']"));
    }

    static isSiteLink(link) {
        return ["https:", "http:"].includes(link.protocol)
            && /(^|\.)literotica\.com$/.test(link.hostname);
    }

    async seriesChapters(url, dom, chapterUrlsUI, story) {
        const chapters = new Map();
        for await (const page of this.pages(url, dom)) {
            const partial = this.chaptersFromMemberPage(page).filter(c => !chapters.has(c.sourceUrl));
            if (!partial.length) {
                throw new Error(UIText.Error.noChaptersFound);
            }
            for (const chapter of partial) {
                chapters.set(chapter.sourceUrl, chapter);
            }
            chapterUrlsUI?.showTocProgress(partial);
        }
        if (story && !chapters.has(story)) {
            throw new Error("Literotica: story missing from series " + url);
        }
        return [...chapters.values()];
    }

    async loadEpubMetaInfo(dom) {
        const section = new URL(dom.baseURI).pathname.split("/")[1];
        const seriesTitle = section === "series" ? dom.querySelector("h1")?.textContent : null;
        if (section === "s") {
            dom = await this.storyOverview(dom);
        } else {
            const first = section === "series"
                ? this.chaptersFromMemberPage(dom)[0]?.sourceUrl
                : dom.querySelector("a[href^='https://www.literotica.com/s/']")?.href;
            if (first) {
                dom = (await HttpClient.wrapFetch(first)).responseXML;
            }
        }
        const article = LiteroticaParser.articleMetadata(dom);
        this.title = seriesTitle || LiteroticaParser.seriesLink(dom)?.textContent.trim()
            || article?.headline
            || dom.querySelector("h1");
        this.author = LiteroticaParser.authorName(article?.author)
            || [...dom.querySelectorAll("a[href*='/authors/']")]
                .map(a => a.textContent.trim() || a.title?.trim())
                .find(name => name)
            || "";
        this.description = article?.description
            ?? dom.querySelector("div[data-tab=\"tabpanel-info\"] div")?.textContent
            ?? "";
        this.tags = LiteroticaParser.tagNames(article?.keywords);
        if (this.tags.length === 0) {
            this.tags = LiteroticaParser.tagNames(
                dom.querySelector("meta[name='keywords']")?.content
            );
        }
        if (this.tags.length === 0) {
            this.tags = [...dom.querySelectorAll("div[data-tab=\"tabpanel-tags\"] a")]
                .map(a => a.textContent.trim())
                .filter(tag => tag !== "");
        }
        this.datePublished = article?.datePublished
            ?? dom.querySelector("meta[property='article:published_time']")?.content
            ?? null;
        return;
    }

    static articleMetadata(dom) {
        for (let element of dom.querySelectorAll("script[type='application/ld+json']")) {
            try {
                let data = JSON.parse(element.textContent);
                let entries = Array.isArray(data) ? data : (data["@graph"] ?? [data]);
                let article = entries.find(entry => {
                    let types = Array.isArray(entry?.["@type"])
                        ? entry["@type"] : [entry?.["@type"]];
                    return types.includes("Article");
                });
                if (article != null) {
                    return article;
                }
            } catch (error) {
                // Ignore unrelated or malformed structured data and use the DOM fallbacks.
            }
        }
        return null;
    }

    static authorName(author) {
        if (Array.isArray(author)) {
            return author.map(a => LiteroticaParser.authorName(a)).filter(a => a).join(", ");
        }
        return (typeof author === "string") ? author.trim() : author?.name?.trim();
    }

    static tagNames(keywords) {
        if (Array.isArray(keywords)) {
            return keywords
                .map(tag => LiteroticaParser.tagName(tag))
                .filter(tag => tag !== "");
        }
        return (typeof keywords === "string")
            ? keywords.split(",").map(tag => tag.trim()).filter(tag => tag !== "")
            : [];
    }

    static tagName(tag) {
        if (typeof tag === "string") {
            return tag.trim();
        }
        return `${tag?.name ?? tag?.tag ?? tag?.keyword ?? ""}`.trim();
    }
    
    extractTitleImpl() {
        return this.title;
    }

    extractAuthor() {
        return this.author;
    }

    extractSubject() {
        let tags = this.tags;
        return tags.join(", ");
    }

    extractDescription() {
        return this.description.trim();
    }

    extractDatePublished() {
        return this.datePublished;
    }

    findCoverImageUrl() {
        return "";
    }

    getUrlOfTopTocPages(dom) {
        const link = dom.querySelector("span.pwrpr a:last-child ");
        let urls = [];
        if (link != null) {
            const limit = parseInt(link.text);
            for (let i = 1; i <= limit; i++) {
                urls.push(LiteroticaParser.buildTopUrl(link, i));
            }
        }
        return urls;
    }
    getUrlOfCategoryTocPages(dom) {
        const link = dom.querySelector("div.b-alpha-links li:last-child a");

        let urls = [];
        if (link != null) {
            const limit = parseInt(link.href.split("/").pop());

            for (let i = 1; i <= limit; i++) {
                urls.push(LiteroticaParser.buildCategoryUrl(link, i));
            }
        }

        return urls;
    }

    static buildTopUrl(link, i) {
        link.search = `?page=${i}`;
        return link.href;
    }
    static buildCategoryUrl(link, i) {
        const pathname = link.pathname.split("/").slice(0, -1);
        link.pathname = pathname.join("/") + `/${i}-page`;
        return link.href;
    }

    chaptersFromMemberPage(dom) {
        const section = new URL(dom.baseURI).pathname.split("/")[1];

        if (section === "series") {
            // The generated CSS class suffixes change between deployments.
            const links = [...dom.querySelectorAll("a[href*='/s/']")].filter(a =>
                LiteroticaParser.isSiteLink(a) && /^\/s\/[^/]+\/?$/.test(a.pathname)
                && !a.closest("nav, aside, footer, [class*='recommend']"));
            const works = links.filter(a => a.closest(
                ".series__works, [class*='series_parts'], [class*='works_item'], section li[class*='_item_']"));
            const listed = links.filter(a => a.closest("li, [role='article']"));
            const chapters = new Map();
            for (const link of works.length ? works : listed.length ? listed : links) {
                const sourceUrl = LiteroticaParser.baseUrl(link.href);
                if (!chapters.has(sourceUrl) || !chapters.get(sourceUrl).title) {
                    chapters.set(sourceUrl, {...util.hyperLinkToChapter(link), sourceUrl});
                }
            }
            return [...chapters.values()];
        } else if (section === "s") {
            let content = dom.querySelector("div.aa_ht");
            return content === null ? [] : util.hyperlinksToChapterList(content);
        } else if (section === "stories") {
            let links = [...dom.querySelectorAll("td.fc a, div.b-story-list-box h3 a, div.b-story-list h3 a")];
            if (0 < links.length) {
                return links.map((a) => util.hyperLinkToChapter(a));
            }
            let content = dom.querySelector("div.b-story-list");
            return content === null ? [] : util.hyperlinksToChapterList(content);
        } 
        else {
            let links = [...dom.querySelectorAll("td.mcol a:first-child")];
            if (0 < links.length) {
                return links.map((a) => util.hyperLinkToChapter(a));
            }
            let content = dom.querySelector("div.b-story-list");
            return content === null ? [] : util.hyperlinksToChapterList(content);
        }
    }

    findContent(dom) {
        const content = dom.querySelector("[itemprop='articleBody']")
            ?? dom.querySelector("div[class*='article__content_'], div.aa_ht, div.b-story-body-x");
        if (content) {
            util.removeChildElementsMatchingSelector(content, "nav, [role='navigation']");
            content.firstElementChild?.style.removeProperty("max-height");
            const last = content.lastElementChild;
            if (last?.textContent.trim() === "Report" && last.matches("a, button, span, div:not(:has(p))")) {
                last.remove();
            }
        }
        return content;
    }

    removeUnwantedElementsFromContentElement(element) {
        super.removeUnwantedElementsFromContentElement(element);
        // Literotica's hydration markers are invalid in EPUB 2 XHTML.
        for (const node of element.querySelectorAll("[data-hk]")) {
            node.removeAttribute("data-hk");
        }
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1");
    }

    // Always start at page one. A sliding pager can reveal additional pages
    // later, or omit a previously advertised last page on intermediate pages.
    async *pages(url, initialDom) {
        const initial = initialDom ? Number(util.getParamFromUrl(initialDom.baseURI, "page") ?? 1) : 0;
        let last = Number.isSafeInteger(initial) ? Math.max(1, initial) : 1;
        for (let number = 1; number <= last; number++) {
            const next = new URL(url);
            if (number > 1) {
                next.searchParams.set("page", number);
            }
            let dom = number === initial ? initialDom : null;
            if (!dom) {
                if (number > 1 || initialDom) {
                    await this.rateLimitDelay();
                }
                dom = (await HttpClient.wrapFetch(next.href)).responseXML;
            }
            if (!dom || LiteroticaParser.baseUrl(dom.baseURI) !== url
                || Number(util.getParamFromUrl(dom.baseURI, "page") ?? 1) !== number) {
                throw new Error("Literotica: unexpected page for " + next.href);
            }
            for (const link of dom.querySelectorAll("a[href*='page='], link[href*='page=']")) {
                if (!URL.canParse(link.href) || LiteroticaParser.baseUrl(link.href) !== url) {
                    continue;
                }
                const page = util.getParamFromUrl(link.href, "page");
                if (/^[1-9]\d*$/.test(page) && Number.isSafeInteger(Number(page))) {
                    last = Math.max(last, Number(page));
                }
            }
            yield dom;
        }
    }

    async fetchChapter(url) {
        let chapter;
        let combined;
        const seen = new Set();
        const base = LiteroticaParser.baseUrl(url);
        const start = this.state.firstPageDom;
        const initial = start && LiteroticaParser.baseUrl(start.baseURI) === base
            ? start.cloneNode(true) : null;
        for await (const page of this.pages(base, initial)) {
            const content = this.findContent(page);
            const text = content?.textContent.trim();
            if (!text && !content?.querySelector("img")) {
                throw new Error(UIText.Error.errorContentNotFound(page.baseURI));
            }
            // Some failed page requests return HTTP 200 with a previous page.
            if (text && seen.has(text)) {
                throw new Error("Literotica: repeated page at " + page.baseURI);
            }
            seen.add(text);
            // Each page needs a block boundary, including pages of bare text.
            // A standalone <br> directly under the EPUB 2 body is invalid.
            util.wrapInnerContentInTag(content, "div");
            if (!chapter) {
                chapter = page;
                combined = content;
            } else {
                util.moveChildElements(content, combined);
            }
        }
        return chapter;
    }
}
