"use strict";

parserFactory.register("skydemonorder.com", () => new SkydemonorderParser());

class SkydemonorderParser extends Parser { // eslint-disable-line no-unused-vars
    constructor() {
        super();
        this.minimumThrottle = 1500;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let comp = dom.querySelector("[wire\\:name='project.chapter-list']");
        let updateUri = dom.querySelector("script[data-update-uri]")?.getAttribute("data-update-uri");
        let csrfToken = dom.querySelector("meta[name='csrf-token']")?.getAttribute("content")
            ?? dom.querySelector("script[data-csrf]")?.getAttribute("data-csrf");
        let snapshot = comp?.getAttribute("wire:snapshot");

        if (comp == null || util.isNullOrEmpty(updateUri) || util.isNullOrEmpty(csrfToken) || util.isNullOrEmpty(snapshot)) {
            return SkydemonorderParser.extractChaptersFromNode(dom, dom.baseURI);
        }

        let currentNode = comp;
        let snapshotData = SkydemonorderParser.parseSnapshotData(snapshot);
        let sort = snapshotData?.sort ?? "oldest";
        let currentPage = snapshotData?.paginators?.[0]?.page ?? 1;

        // If the Livewire chapter list has not been lazy-loaded yet, trigger __lazyLoad
        if (currentNode.querySelector("div[data-chapter-list]") == null) {
            let xIntersect = comp.getAttribute("x-intersect") ?? "";
            let lazyParam = xIntersect.match(/__lazyLoad\(['"]([^'"]+)['"]\)/)?.[1];
            if (lazyParam != null) {
                let res = await this.callLivewire(updateUri, csrfToken, snapshot, "__lazyLoad", [lazyParam]);
                if (res != null) {
                    snapshot = res.snapshot;
                    currentNode = SkydemonorderParser.parseHtmlFragment(res.html);
                    snapshotData = SkydemonorderParser.parseSnapshotData(snapshot);
                    sort = snapshotData?.sort ?? sort;
                    currentPage = snapshotData?.paginators?.[0]?.page ?? 1;
                }
            }
        }

        // If the user opened WebToEpub while viewing a page > 1, start from page 1
        if (currentPage > 1) {
            let res = await this.callLivewire(updateUri, csrfToken, snapshot, "gotoPage", [1]);
            if (res != null) {
                snapshot = res.snapshot;
                currentNode = SkydemonorderParser.parseHtmlFragment(res.html);
            }
        }

        let chapters = SkydemonorderParser.extractChaptersFromNode(currentNode, dom.baseURI);
        chapterUrlsUI?.showTocProgress(chapters);

        let totalPages = SkydemonorderParser.extractTotalPages(currentNode);
        for (let page = 2; page <= totalPages; ++page) {
            await util.sleep(this.minimumThrottle);
            let res = await this.callLivewire(updateUri, csrfToken, snapshot, "gotoPage", [page]);
            if (res == null) {
                break;
            }
            snapshot = res.snapshot;
            let pageNode = SkydemonorderParser.parseHtmlFragment(res.html);
            let partial = SkydemonorderParser.extractChaptersFromNode(pageNode, dom.baseURI);
            chapters.push(...partial);
            chapterUrlsUI?.showTocProgress(partial);
        }

        // Deduplicate while preserving order
        let seen = new Set();
        chapters = chapters.filter(c => {
            if (seen.has(c.sourceUrl)) {
                return false;
            }
            seen.add(c.sourceUrl);
            return true;
        });

        return sort === "newest" ? chapters.reverse() : chapters;
    }

    async callLivewire(updateUri, csrfToken, snapshot, method, params) {
        let fetchOptions = {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json",
                "X-Livewire": "1"
            },
            body: JSON.stringify({
                _token: csrfToken,
                components: [{
                    snapshot: snapshot,
                    updates: {},
                    calls: [{
                        method: method,
                        params: params,
                        metadata: {}
                    }]
                }]
            })
        };
        let json = (await HttpClient.fetchJson(updateUri, fetchOptions)).json;
        let component = json?.components?.[0];
        if (component?.snapshot == null || component?.effects?.html == null) {
            return null;
        }
        return {
            snapshot: component.snapshot,
            html: component.effects.html
        };
    }

    static parseSnapshotData(snapshotStr) {
        try {
            return JSON.parse(snapshotStr)?.data ?? null;
        } catch {
            return null;
        }
    }

    static parseHtmlFragment(html) {
        return new DOMParser().parseFromString(html, "text/html");
    }

    static extractTotalPages(node) {
        let nav = node.querySelector("nav[aria-label='Chapter pages']");
        if (nav == null) {
            return 1;
        }
        let maxPage = 1;
        let textMatch = nav.textContent.match(/Page\s+\d+\s+of\s+(\d+)/i);
        if (textMatch != null) {
            maxPage = Math.max(maxPage, parseInt(textMatch[1], 10));
        }
        for (let btn of nav.querySelectorAll("[aria-label^='Go to page ']")) {
            let num = parseInt(btn.getAttribute("aria-label").replace("Go to page ", ""), 10);
            if (!isNaN(num)) {
                maxPage = Math.max(maxPage, num);
            }
        }
        return maxPage;
    }

    static extractChaptersFromNode(node, baseURI) {
        return [...node.querySelectorAll("a[data-test='chapter-row']")]
            .map(a => SkydemonorderParser.rowToChapter(a, baseURI))
            .filter(Boolean);
    }

    static rowToChapter(link, baseURI) {
        let rawHref = link.getAttribute("href");
        if (util.isNullOrEmpty(rawHref)) {
            return null;
        }
        let sourceUrl = new URL(rawHref, baseURI).href;
        let titleEl = link.querySelector(":scope > span > span:first-child");
        let title = (titleEl?.textContent ?? link.textContent).trim();
        let isPaid = link.querySelector("svg[aria-label='Paid']") != null;
        return {
            sourceUrl: sourceUrl,
            title: title,
            isIncludeable: !isPaid
        };
    }

    findContent(dom) {
        return dom.querySelector("#chapter-body");
    }

    extractTitleImpl(dom) {
        return dom.querySelector("#main-content h1, main h1, h1");
    }

    extractAuthor(dom) {
        let author = dom.querySelector("a[data-author-line] .font-medium, a[data-author-line] span > span");
        return author != null ? author.textContent.trim() : super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let items = [...dom.querySelectorAll("div[x-data*='tagsExpanded'] a[href*='/projects?g='], div[x-data*='tagsExpanded'] a[href*='/projects?t=']")]
            .map(a => a.textContent.trim())
            .filter(Boolean);
        return [...new Set(items)].join(", ");
    }

    findChapterTitle(dom) {
        return dom.querySelector("main header h1, h1");
    }

    findCoverImageUrl(dom) {
        let img = dom.querySelector("#main-content img.object-cover, div.order-1.flex.justify-center img");
        if (img != null) {
            return img.getAttribute("src") || img.src || null;
        }
        return dom.querySelector("meta[property='og:image']")?.getAttribute("content") ?? null;
    }

    getInformationEpubItemChildNodes(dom) {
        let nodes = [...dom.querySelectorAll("div[x-ref='description'] p")];
        if (nodes.length === 0) {
            nodes = [...dom.querySelectorAll("div[x-ref='desc'] p")];
        }
        return nodes;
    }
}
