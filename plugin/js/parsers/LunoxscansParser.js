"use strict";

parserFactory.register("lunoxscans.com", () => new LunoxscansParser());

/**
 * Parser for https://lunoxscans.com/.
 */
class LunoxscansParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 2000;
        this.seriesData = null;
    }

    extractSeriesSlug(urlString) {
        let url = new URL(urlString);
        let segments = url.pathname.split("/").filter(Boolean);
        let novelsIndex = segments.indexOf("novels");
        if (novelsIndex !== -1 && segments[novelsIndex + 1]) {
            return segments[novelsIndex + 1];
        }
        return segments[segments.length - 1];
    }

    async loadEpubMetaInfo(dom) {
        let seriesSlug = this.extractSeriesSlug(dom.baseURI);
        let apiUrl = `https://api.lunoxscans.com/series/${encodeURIComponent(seriesSlug)}`;
        this.seriesData = (await HttpClient.fetchJson(apiUrl)).json;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        if (!this.seriesData) {
            await this.loadEpubMetaInfo(dom);
        }
        let seriesId = this.seriesData.id;
        let seriesSlug = this.seriesData.series_slug;
        let chapters = [];
        let page = 1;
        let lastPage = 1;

        do {
            let apiUrl = `https://api.lunoxscans.com/chapter/query?page=${page}&perPage=100&series_id=${seriesId}&order=asc`;
            let json = (await HttpClient.fetchJson(apiUrl)).json;
            lastPage = json.meta?.last_page ?? 1;

            let pageChapters = (json.data ?? []).map((chapter) => {
                let titleParts = [chapter.chapter_name, chapter.chapter_title]
                    .filter(part => part && part.trim());
                return {
                    sourceUrl: `https://lunoxscans.com/series/novels/${seriesSlug}/${chapter.chapter_slug}`,
                    title: titleParts.join(" - "),
                    isIncludeable: !chapter.price || chapter.price === 0
                };
            });
            chapters.push(...pageChapters);
            chapterUrlsUI?.showTocProgress(pageChapters);

            page++;
            if (page <= lastPage) {
                await this.rateLimitDelay();
            }
        } while (page <= lastPage);

        return chapters;
    }

    findContent(dom) {
        return dom.querySelector("div[data-reader-text='true'], div[data-chapter-body='true']");
    }

    findChapterTitle(dom) {
        return dom.querySelector("section[data-chapter-slug] h1, main h1");
    }

    removeUnwantedElementsFromContentElement(element) {
        const suspects = element.querySelectorAll("p:first-of-type, p:last-of-type");
        [...suspects]
            .filter(suspect => suspect.textContent.includes("Lunox"))
            .forEach(suspect => suspect.remove());
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        return this.seriesData?.title || dom.querySelector("h1");
    }

    extractAuthor(dom) {
        return this.seriesData?.author?.trim() || super.extractAuthor(dom);
    }

    extractSubject() {
        return (this.seriesData?.tags ?? [])
            .map(tag => tag.name?.trim())
            .filter(Boolean)
            .join(", ");
    }

    extractDescription() {
        if (!this.seriesData?.description) {
            return "";
        }
        return util.sanitize(this.seriesData.description).body.textContent.trim();
    }

    findCoverImageUrl(dom) {
        return this.seriesData?.thumbnail
            || dom.querySelector("meta[property='og:image']")?.getAttribute("content")
            || null;
    }
}
