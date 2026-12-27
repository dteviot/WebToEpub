"use strict";

parserFactory.register("shanghaifantasy.com", () => new ShanghaifantasyParser());

class ShanghaifantasyParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 10000;
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        this.novelUrl = dom.baseURI;
        let category = dom.querySelector("#chapterList[data-cat]")?.getAttribute("data-cat");
        if (!category) {
            return [];
        }
        let allChapters = [];
        let page = 1;
        let hasMore = true;
        while (hasMore) {
            let tocUrl = `https://shanghaifantasy.com/wp-json/fiction/v1/chapters?category=${category}&order=asc&page=${page}&per_page=100`;
            try {
                let json = (await HttpClient.fetchJson(tocUrl, { parser: this })).json;
                if (!json || json.length === 0) {
                    break;
                }
                let chapters = this.buildChapterUrls(json);
                allChapters = allChapters.concat(chapters);

                if (chapterUrlsUI) {
                    chapterUrlsUI.showTocProgress(chapters);
                }

                if (json.length < 100) {
                    break;
                }
                page++;
                await this.rateLimitDelay();
            } catch (err) {
                if (allChapters.length > 0) {
                    break;
                } else {
                    throw err;
                }
            }
        }
        return allChapters;
    }

    async fetchChapter(url) {
        return (await HttpClient.wrapFetch(url, { parser: this })).responseXML;
    }

    isCustomHTTPError(response) {
        return response.status === 403 || response.status === 429;
    }

    setCustomHTTPErrorResponse(url, wrapOptions, checkedresponse) {
        let captchaUrl = url.includes("/wp-json/")
            ? (this.novelUrl || checkedresponse.url || url)
            : (checkedresponse.url || url);
        return {
            url,
            wrapOptions,
            response: {
                url: captchaUrl,
                status: 403,
                retryDelay: []
            },
            errorMessage: "Shanghai Fantasy requires solving an anti-bot/captcha check. Click 'Open URL for Captcha' to complete the check in your browser, then retry."
        };
    }

    isCustom200Error(response) {
        let title = response.responseXML?.title ?? "";
        let bodyText = response.responseXML?.body?.textContent ?? "";
        return title === "Just a moment..."
            || bodyText.includes("Quick check to protect our translators");
    }

    setCustom200ErrorResponse(url, wrapOptions, checkedresponse) {
        return this.setCustomHTTPErrorResponse(url, wrapOptions, checkedresponse.response ?? { url });
    }

    buildChapterUrls(json) {
        return json.map(a => ({
            title: util.sanitize(a.title || "").body.textContent.trim(),
            sourceUrl: a.permalink,
            isIncludeable: !a.locked
        }));
    }

    findContent(dom) {
        let content = dom.querySelector("div.contenta.sf-chapter-content, div.sf-chapter-content, div.contenta");
        if (!content) {
            return dom.querySelector("body > div.flex");
        }
        let childCount = content.querySelectorAll("div, p").length;
        return (childCount <= 3)
            ? dom.querySelector("body > div.flex")
            : content;
    }

    extractTitleImpl(dom) {
        let title = dom.querySelector("h1.sf-title, p.font-secondary")?.textContent?.trim();
        return title || super.extractTitleImpl(dom);
    }

    extractAuthor(dom) {
        let items = [...dom.querySelectorAll(".sf-byline-item, div.grid p")];
        let authorElement = items.find(el => el.textContent.includes("Author:"));
        if (authorElement) {
            return authorElement.textContent.replace(/^\s*Author:\s*/i, "").trim();
        }
        return super.extractAuthor(dom);
    }

    extractSubject(dom) {
        let genres = [...dom.querySelectorAll(".sf-genre-chip")]
            .map(el => el.textContent.trim())
            .filter(Boolean);
        return genres.join(", ");
    }

    removeUnwantedElementsFromContentElement(element) {
        util.removeChildElementsMatchingSelector(
            element,
            ".ai-viewport-1, .ai-viewport-2, .ai-viewport-3, .code-block, ins.adsbygoogle, script, span.footnote_tooltip, .patreon1, section, nav, button, template, #comments, footer, .hideme"
        );

        let stripAlpineAttrs = (el) => {
            el.removeAttribute(":style");
            el.removeAttribute(":class");
            el.removeAttribute("@click.outside");
        };
        stripAlpineAttrs(element);
        for (let e of [...element.querySelectorAll("div")]) {
            stripAlpineAttrs(e);
        }

        super.removeUnwantedElementsFromContentElement(element);
    }

    findChapterTitle(dom) {
        return dom.querySelector("h1.sf-chapter-title")
            || dom.querySelector("title")?.textContent
            || null;
    }

    findCoverImageUrl(dom) {
        let img = dom.querySelector("img.sf-cover-img, div.md\\:max-w-3xl > img");
        return img ? img.src : super.findCoverImageUrl(dom);
    }

    getInformationEpubItemChildNodes(dom) {
        return [...dom.querySelectorAll(".sf-synopsis-body, div#editdescription")];
    }
}
