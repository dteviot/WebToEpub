"use strict";

parserFactory.register("ranobes.net", () => new RanobesNetParser());
parserFactory.register("ranobes.top", () => new RanobesNetParser());
parserFactory.register("ranobes.com", () => new RanobesParser());

class RanobesParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 30000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let chapters = [];
        let tocUrl = dom.querySelector("div.r-fullstory-chapters-foot a[title='Go to table of contents']")?.href;
        if (tocUrl == null) {
            tocUrl = dom.querySelector("div.r-fullstory-chapters-foot a[title='Перейти в оглавление']")?.href;
        }
        if (tocUrl == null) {
            return [...dom.querySelectorAll("ul.chapters-scroll-list a")]
                .map(a => ({
                    sourceUrl: a.href,
                    title: a.querySelector(".title").textContent
                })).reverse();
        }
        let options = {
            parser: this
        };
        let tocDom = (await HttpClient.wrapFetch(tocUrl, options)).responseXML;
        let urlsOfTocPages = RanobesParser.extractTocPageUrls(tocDom, tocUrl);
        return (await this.getChaptersFromAllTocPages(chapters,
            this.extractPartialChapterList, urlsOfTocPages, chapterUrlsUI, options)).reverse();
    }

    static extractTocPageUrls(dom, baseUrl) {
        let max = RanobesParser.extractTocJson(dom)?.pages_count ?? 0;
        let tocUrls = [];
        for (let i = 1; i <= max; ++i) {
            tocUrls.push(`${baseUrl}page/${i}/`);
        }
        return tocUrls;
    }

    static extractTocJson(dom) {
        let baseURL = new URL(dom.baseURI).hostname;
        if (baseURL != "ranobes.com") {
            let startString = "window.__DATA__ = ";
            let scriptElement = [...dom.querySelectorAll("script")]
                .filter(s => s.textContent.includes(startString))[0];
            return (scriptElement != null)
                ? util.locateAndExtractJson(scriptElement.textContent, startString)
                : { chapters: [], pages_count: 0 };
        } else {
            let linkElement = Math.max(...[...dom.querySelectorAll(".pages a")].map(a => parseInt(a.textContent)));
            return (Infinity == linkElement || -Infinity == linkElement) ?
                { chapters: [], pages_count: 0 }
                : { chapters: [], pages_count: linkElement };
        }
    }

    extractPartialChapterList(dom) {
        let baseURL = new URL(dom.baseURI).hostname;
        if (baseURL != "ranobes.com") {
            return RanobesParser.extractTocJson(dom).chapters.map(c => ({
                sourceUrl: c.link,
                title: c.title
            }));
        } else {
            let Chapterlist = dom.querySelector("#dle-content");
            let RemoveNavigation = Chapterlist.querySelector(".navigation");
            Chapterlist.removeChild(RemoveNavigation);
            return util.hyperlinksToChapterList(Chapterlist);
        }
    }

    findContent(dom) {
        return dom.querySelector("div#arrticle");
    }

    extractTitleImpl(dom) {
        let title = dom.querySelector("h1.title");
        util.removeChildElementsMatchingSelector(title, "span.subtitle, span[hidden]");
        return title;
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelector("span[itemprop='creator'] a");
        return authorLabel?.textContent ?? super.extractAuthor(dom);
    }

    findChapterTitle(dom) {
        let title = dom.querySelector("h1.title, div#arrticle h1, div#arrticle h2, div#arrticle h3");
        util.removeChildElementsMatchingSelector(title, "span, div");
        return title ? title.textContent : super.findChapterTitle(dom);
    }

    findCoverImageUrl(dom) {
        return util.getFirstImgSrc(dom, "div.r-fullstory-poster");
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll("div.moreless__full")];
    }

    cleanInformationNode(node) {
        util.removeChildElementsMatchingSelector(node, "a");
        return node;
    }
}

class RanobesNetParser extends RanobesParser {
    constructor() {
        super();
        this.minimumThrottle = 60000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let options = {
            parser: this
        };
        let tocDom = dom;
        let tocUrl = dom.baseURI;
        let pathname = new URL(dom.baseURI).pathname;
        if (!/^\/chapters\/\d+\/?$/.test(pathname)) {
            if (pathname.startsWith("/chapters/")) {
                tocUrl = dom.baseURI.replace(/page\/\d+\/?$/, "");
            } else {
                tocUrl = dom.querySelector("div.r-fullstory-chapters-foot a[title='Go to table of contents']")?.href;
                if (tocUrl == null) {
                    tocUrl = dom.querySelector("div.r-fullstory-chapters-foot a[title='Перейти в оглавление']")?.href;
                }
                if (tocUrl == null) {
                    tocUrl = dom.querySelector("div.r-fullstory-chapters-foot a[href*='/chapters/']")?.href;
                }
                if (tocUrl == null) {
                    return [...dom.querySelectorAll("ul.chapters-scroll-list a")]
                        .map(a => ({
                            sourceUrl: a.href,
                            title: a.querySelector(".title").textContent
                        })).reverse();
                }
            }
            tocDom = (await HttpClient.wrapFetch(tocUrl, options)).responseXML;
        }
        let chapters = this.extractPartialChapterList(tocDom);
        let urlsOfTocPages = RanobesNetParser.extractTocPageUrls(tocDom, tocUrl);
        return (await this.getChaptersFromAllTocPages(chapters,
            this.extractPartialChapterList, urlsOfTocPages, chapterUrlsUI, options)).reverse();
    }

    static extractTocPageUrls(dom, baseUrl) {
        let max = RanobesNetParser.extractTocJson(dom)?.pages_count ?? 0;
        let cleanBase = baseUrl.replace(/page\/\d+\/?$/, "");
        if (!cleanBase.endsWith("/")) {
            cleanBase += "/";
        }
        let tocUrls = [];
        for (let i = 2; i <= max; ++i) {
            tocUrls.push(`${cleanBase}page/${i}/`);
        }
        return tocUrls;
    }

    static extractTocJson(dom) {
        let chaptersData = dom.querySelector("script#chapters-data");
        if (chaptersData != null) {
            try {
                return JSON.parse(chaptersData.textContent);
            } catch {
                // fall through to legacy window.__DATA__ extraction
            }
        }
        let startString = "window.__DATA__ = ";
        let scriptElement = [...dom.querySelectorAll("script")]
            .filter(s => s.textContent.includes(startString))[0];
        return (scriptElement != null)
            ? util.locateAndExtractJson(scriptElement.textContent, startString)
            : { chapters: [], pages_count: 0 };
    }

    extractPartialChapterList(dom) {
        return RanobesNetParser.extractTocJson(dom).chapters.map(c => ({
            sourceUrl: c.link,
            title: c.title
        }));
    }

    extractAuthor(dom) {
        let authorLabel = dom.querySelector("span[itemprop='creator'] a, .r-fullstory-spec a[href*='/tags/authors/']");
        return authorLabel?.textContent?.trim() ?? super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll("#mc-fs-genre a")];
        return genres.map(e => e.textContent.trim()).filter(Boolean).join(", ");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(element, "div.free-support-top");
        super.removeUnwantedElementsFromContentElement(element);
    }

    async fetchChapter(url) {
        let options = {
            parser: this
        };
        return (await HttpClient.wrapFetch(url, options)).responseXML;
    }

    //Use this option if the parser isn't sending the correct HTTP header for 403 etc.
    isCustomHTTPError(response) {  // eslint-disable-line no-unused-vars
        return (response.status == 503);
    }

    setCustomHTTPErrorResponse(url, wrapOptions) {
        let newresp = {};
        newresp.url = url;
        newresp.wrapOptions = wrapOptions;
        newresp.response = {};
        newresp.response.url = url;
        newresp.response.status = 403;
        return newresp;
    }

    isCustom200Error(response) {
        let title = response.responseXML?.title;
        return title === "Just a moment..." || title === "DDoS-Guard";
    }

    setCustom200ErrorResponse(url, wrapOptions) {
        let newresp = {};
        newresp.url = url;
        newresp.wrapOptions = wrapOptions;
        newresp.response = {};
        newresp.response.url = url;
        newresp.response.status = 403;
        return newresp;
    }
}