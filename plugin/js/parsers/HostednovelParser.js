"use strict";

parserFactory.register("hostednovel.com", () => new HostednovelParser());

class HostednovelParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 2000;
        this.novelData = null;
        this.novelBaseUrl = null;
    }

    async setupHeaders(referer) {
        await HttpClient.setDeclarativeNetRequestRules([
            {
                id: 1,
                priority: 1,
                action: {
                    type: "modifyHeaders",
                    requestHeaders: [
                        { header: "origin", operation: "remove" },
                        { header: "referer", operation: "set", value: referer || "https://hostednovel.com/" },
                        { header: "sec-fetch-site", operation: "set", value: "same-origin" },
                        { header: "sec-fetch-mode", operation: "set", value: "cors" },
                        { header: "sec-fetch-dest", operation: "set", value: "empty" }
                    ]
                },
                condition: {
                    urlFilter: "*://hostednovel.com/*",
                    resourceTypes: ["xmlhttprequest"]
                }
            }
        ]);
    }

    extractNovelBaseUrl(urlString) {
        let url = new URL(urlString);
        let match = url.pathname.match(/^\/novel\/([^/]+)/i);
        if (match) {
            return `${url.origin}/novel/${match[1]}`;
        }
        return `${url.origin}${url.pathname}`;
    }

    extractInertiaProps(dom) {
        let script = dom.querySelector("script[data-page]");
        if (script?.textContent) {
            try {
                return JSON.parse(script.textContent)?.props ?? null;
            } catch {
                // Ignore malformed JSON
            }
        }
        let el = dom.querySelector("[data-page]");
        let attr = el?.getAttribute("data-page");
        if (attr && attr.trim().startsWith("{")) {
            try {
                return JSON.parse(attr)?.props ?? null;
            } catch {
                // Ignore malformed JSON
            }
        }
        return null;
    }

    async loadEpubMetaInfo(dom) {
        let props = this.extractInertiaProps(dom);
        let slugMatch = new URL(dom.baseURI).pathname.match(/^\/novel\/([^/]+)/i);
        let slug = slugMatch ? slugMatch[1] : null;
        if (props?.novel && (!slug || props.novel.slug === slug)) {
            this.novelData = props.novel;
        } else {
            this.novelData = null;
        }
    }

    static stripHtmlTags(str) {
        return String(str || "").replace(/<[^>]*>/g, "").trim();
    }

    static mapChapterItem(ch, baseOrigin) {
        let sourceUrl = new URL(ch.link, baseOrigin).href;
        let title = HostednovelParser.stripHtmlTags(ch.translated_title || ch.title || `Chapter ${ch.number}`);
        return {
            sourceUrl,
            title,
            isIncludeable: ch.is_readable !== false
        };
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        if (!this.novelData) {
            await this.loadEpubMetaInfo(dom);
        }
        let novelBaseUrl = this.novelData?.link || this.extractNovelBaseUrl(dom.baseURI);
        this.novelBaseUrl = novelBaseUrl;
        await this.setupHeaders(novelBaseUrl);
        let baseOrigin = new URL(novelBaseUrl).origin;
        let firstUrl = new URL(novelBaseUrl);
        firstUrl.searchParams.set("sort", "asc");

        let chapters = [];
        let seen = new Set();
        let nextUrl = firstUrl.href;

        while (nextUrl) {
            let data = (await HttpClient.fetchJson(nextUrl, {
                method: "GET",
                credentials: "include",
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest",
                    "X-Infinite-Toc": "1"
                }
            })).json;

            let rawList = Array.isArray(data?.chapters?.data)
                ? data.chapters.data
                : (Array.isArray(data?.chapters) ? data.chapters : []);

            let partial = [];
            for (let ch of rawList) {
                if (!ch?.link) {
                    continue;
                }
                let mapped = HostednovelParser.mapChapterItem(ch, baseOrigin);
                if (!seen.has(mapped.sourceUrl)) {
                    seen.add(mapped.sourceUrl);
                    partial.push(mapped);
                    chapters.push(mapped);
                }
            }
            if (chapterUrlsUI && partial.length > 0) {
                chapterUrlsUI.showTocProgress(partial);
            }

            let nextPageUrl = data?.chapters?.next_page_url || null;
            if (nextPageUrl && nextPageUrl !== nextUrl) {
                nextUrl = new URL(nextPageUrl, baseOrigin).href;
            } else {
                nextUrl = null;
            }
        }
        return chapters;
    }

    isCustom200Error(response) {
        return response?.json?.chapter?.needs_verification === true;
    }

    setCustom200ErrorResponse(url, wrapOptions, checkedresponse) {
        return {
            url,
            wrapOptions,
            response: {
                url: checkedresponse?.response?.url || url,
                status: 403
            }
        };
    }

    async fetchChapter(url) {
        await this.setupHeaders(this.novelBaseUrl || url);
        let data = (await HttpClient.fetchJson(url, {
            method: "GET",
            credentials: "include",
            headers: {
                "Accept": "application/json",
                "X-Requested-With": "XMLHttpRequest",
                "X-Infinite-Chapter": "1"
            },
            parser: this
        })).json;

        let chapter = data?.chapter;
        if (!chapter) {
            throw new Error(`No chapter data returned for ${url}`);
        }
        if (chapter.needs_login) {
            throw new Error(`Chapter "${HostednovelParser.stripHtmlTags(chapter.title)}" requires logging in on hostednovel.com.`);
        }
        if (chapter.is_readable === false) {
            throw new Error(`Chapter "${HostednovelParser.stripHtmlTags(chapter.title)}" is locked or not readable.`);
        }
        return this.buildChapter(chapter, url);
    }

    buildChapter(chapter, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        let titleText = HostednovelParser.stripHtmlTags(chapter.translated_title || chapter.title || "");
        if (titleText) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = titleText;
            newDoc.content.appendChild(heading);
        }

        if (chapter.parsed_content) {
            let sanitized = util.sanitize(chapter.parsed_content);
            util.moveChildElements(sanitized.body, newDoc.content);
        }

        if (chapter.notes && HostednovelParser.stripHtmlTags(chapter.notes).length > 0) {
            let notesDiv = newDoc.dom.createElement("div");
            notesDiv.className = "chapter-notes";
            let notesHeading = newDoc.dom.createElement("h3");
            notesHeading.textContent = "Translator Notes";
            notesDiv.appendChild(notesHeading);
            let sanitizedNotes = util.sanitize(chapter.notes);
            util.moveChildElements(sanitizedNotes.body, notesDiv);
            newDoc.content.appendChild(notesDiv);
        }

        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    populateUIImpl() {
        document.getElementById("removeAuthorNotesRow").hidden = false;
    }

    removeUnwantedElementsFromContentElement(element) {
        this.tagAuthorNotesBySelector(element, "div.chapter-notes, div.bg-light-200");
        util.removeChildElementsMatchingSelector(element, "div.adbox");
        super.removeUnwantedElementsFromContentElement(element);
    }

    extractTitleImpl(dom) {
        if (this.novelData?.name) {
            return this.novelData.name;
        }
        let link = dom.querySelector("h1");
        if (link) {
            util.removeChildElementsMatchingSelector(link, "a");
            return link;
        }
        return super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        return this.novelData?.author?.trim() || super.extractAuthor(dom);
    }

    extractSubject() {
        let genres = (this.novelData?.genres ?? [])
            .map(g => (typeof g === "string" ? g : g?.name)?.trim())
            .filter(Boolean);
        return [...new Set(genres)].join(", ");
    }

    extractDescription(dom) {
        if (this.novelData?.synopsis) {
            return util.sanitize(this.novelData.synopsis).body.textContent.trim();
        }
        if (this.novelData?.description) {
            return this.novelData.description.trim();
        }
        return dom.querySelector(".prose")?.textContent?.trim() || "";
    }

    findCoverImageUrl() {
        return this.novelData?.cover_url || null;
    }
}
