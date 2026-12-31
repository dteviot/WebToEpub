"use strict";

parserFactory.register("patreon.com", () => new PatreonParser());

class PatreonParser extends Parser {
    // Load More uses Patreon's next-page URL from the original tab.
    async getChapterUrls(dom, chapterUrlsUI) {
        if (this.isCollectionList(dom)) {
            return this.getCollectionLinks(dom);
        }
        let cards = [...dom.querySelectorAll("div[data-tag='post-card']")];
        const feed = cards.length && await this.getFeed().catch(() => null);
        if (feed?.next && main.getCurrentParser() === this) this.addLoadMoreButton(chapterUrlsUI, feed.next);
        return feed?.chapters ?? cards
            .filter(c => this.hasAccessableContent(c))
            .map(s => this.cardToChapter(s)).reverse();
    }

    async getFeed(next = null) {
        const tabId = Number(new URLSearchParams(location.search).get("id"));
        if (!tabId) return null;
        const func = PatreonParser.readFeed;
        const args = [this.state.chapterListUrl, next];
        if (chrome.runtime.getManifest().manifest_version === 2) {
            return new FirefoxTabLoaderAdapter().runScript(tabId, func, args);
        }
        const [frame] = await chrome.scripting.executeScript({target: {tabId}, world: "MAIN", func, args});
        return frame.result;
    }

    // Runs in the source tab. React uses camelCase and the API uses snake_case.
    static readFeed = async (source, next) => {
        if (location.href !== source || location.origin !== "https://www.patreon.com") return null;

        const toPage = (posts, more) => ({
            chapters: posts
                .filter(p => (p.currentUserCanView ?? p.current_user_can_view) === true
                    && p.url?.startsWith(location.origin + "/"))
                .map(p => ({
                    sourceUrl: p.url, title: p.title?.trim() || p.url,
                    content_json_string: p.contentJsonString ?? p.content_json_string
                })).reverse(),
            next: more?.startsWith(location.origin + "/api/posts?") && more !== next ? more : null
        });

        if (next) {
            // Use the page's request context in Firefox MV2 as well.
            const request = globalThis.content?.fetch ?? fetch; // eslint-disable-line no-undef
            const response = await request(next, {mode: "same-origin", redirect: "error"});
            if (!response.ok) return {error: response.status};
            const {data, links} = await response.json();
            return toPage(data.map(p => p.attributes), links?.next);
        }

        // Walk up from a post card to the React component holding the full feed.
        const card = document.querySelector("div[data-tag='post-card']");
        const node = card.wrappedJSObject ?? card;
        const key = Object.keys(node).find(k => k.startsWith("__reactFiber$"));
        for (let fiber = node[key]; fiber; fiber = fiber.return) {
            for (let hook = fiber.memoizedState; hook; hook = hook.next) {
                const feed = hook.memoizedState?.current?.value?.nion;
                if (feed?.obj?.[0]?.postType) return toPage(Array.from(feed.obj), feed.extra?.links?.next);
            }
        }
        return null;
    };

    async getOlderChapters(url) {
        const {chapters, next, error} = await this.getFeed(url) ?? {};
        if (!chapters) throw new Error("Could not load Patreon posts. " + (error ?? "Check the original tab."));

        const current = this.getPagesToFetch();
        const older = this.cleanWebPageUrls(chapters).filter(c => !current.has(c.sourceUrl));
        // Pass only URLs for existing rows so the reading list can't change their selections.
        const urls = Array.from(current.keys(), sourceUrl => ({sourceUrl}));
        await this.userPreferences.readingList.deselectOldChapters(this.state.chapterListUrl, older.concat(urls));
        return {current, older, next};
    }

    addLoadMoreButton(ui, url) {
        const button = document.createElement("button");
        button.id = "patreonLoadMore";
        button.textContent = "Load More";
        document.getElementById("selectAllUrlsButton").before(button);

        let reversed = false;
        const reverse = document.getElementById("reverseChapterUrlsOrderButton");
        const toggleOrder = () => reversed = !reversed;
        reverse.addEventListener("click", toggleOrder);
        // Both Reset and the Library restore the Load and Analyse button.
        const reset = new MutationObserver(removeButton);
        reset.observe(document.getElementById("loadAndAnalyseButton"), {attributeFilter: ["hidden"]});
        function removeButton() {
            reset.disconnect();
            reverse.removeEventListener("click", toggleOrder);
            button.remove();
        }

        const canLoad = () => button.isConnected && main.getCurrentParser() === this
            && !window.workInProgress && ui.usingTable !== false;
        button.onclick = async () => {
            if (!canLoad()) return;
            button.disabled = true;
            const cooldown = util.sleep(2000);
            try {
                const {current, older, next} = await this.getOlderChapters(url);
                if (!canLoad() || current !== this.getPagesToFetch()) return;

                const existing = [...current.values()];
                const chapters = reversed ? existing.concat(older.reverse()) : older.concat(existing);
                ui.populateChapterUrlsTable(chapters);
                // Keep Shift-click anchored to the same chapter after prepending older rows.
                if (!reversed && ChapterUrlsUI.lastSelectedRow !== null) ChapterUrlsUI.lastSelectedRow += older.length;
                this.setPagesToFetch(chapters);
                url = next;
                if (!url) removeButton();
            } catch (error) {
                if (canLoad()) ErrorLog.showErrorMessage(error);
            } finally {
                await cooldown;
                button.disabled = false;
            }
        };
    }

    setPagesToFetch(chapters) {
        // Edit Chapter URLs rebuilds chapters from links, losing the cached text.
        const current = this.getPagesToFetch();
        for (const chapter of chapters) {
            const cached = current.get(chapter.sourceUrl);
            if (!cached?.content_json_string || cached === chapter) continue;
            chapter.content_json_string = cached.content_json_string;
            if (chapter.title === "[placeholder]") chapter.title = cached.title;
        }
        super.setPagesToFetch(chapters);

        // Filters hold row references. Apply Changes rebuilds the table after this call.
        if (document.querySelector("#sbFilters:not([hidden])")) {
            queueMicrotask(() => {
                const unchecked = chapters.filter(c => !c.isIncludeable);
                ChapterUrlsUI.Filters.init();
                ChapterUrlsUI.Filters.Filter();
                for (const c of unchecked) ChapterUrlsUI.setRowCheckboxState(c.row, false);
            });
        }
    }

    // Skip creator feeds and collections when adding the first page as a chapter.
    addFirstPageUrlToWebPages(url, firstPageDom, webPages) {
        return /\/posts\/[^/]+\/?$/.test(new URL(url).pathname)
            ? super.addFirstPageUrlToWebPages(url, firstPageDom, webPages)
            : webPages;
    }

    getCollectionLinks(dom) {
        // Patreon's generated CSS class names change often, so find posts
        // by their /posts/ links and match classes by stable fragments only.
        let getTitle = (link) => {
            if (this.isCondensedView(dom)) {
                let title = [...link.querySelectorAll("[class*='lineClamp1']")]
                    .map(s => s.textContent.trim())
                    .join(" ");
                return title;
            }
            let heading = link.querySelector("h1, h2, h3, h4, [data-tag='post-title']");
            let title = (heading ?? link).textContent.trim();
            return title;
        };
        // Locked posts have an IconLock SVG inside the link or its row.
        let isLocked = (link) => {
            let row = link.parentElement;
            return (link.querySelector("svg[data-tag='IconLock']") !== null)
                || ((row !== null) && (row.querySelector("svg[data-tag='IconLock']") !== null));
        };

        let seen = new Set();
        let chapters = [];
        for (let link of dom.querySelectorAll("a[href*='/posts/']")) {
            let url = link.href;
            if (url.includes("#") || seen.has(url) || isLocked(link)) {
                continue;
            }
            let title = getTitle(link);
            if (title === "") {
                continue;
            }
            seen.add(url);
            chapters.push({ sourceUrl: url, title: title });
        }
        return chapters;
    }

    cardToChapter(card) {
        let title = card.querySelector("span[data-tag='post-title']").textContent;
        let link = this.getUrlOfContent(card);
        return ({
            title: title.trim(),
            sourceUrl:  link.href
        });
    }

    hasAccessableContent(card) {
        let link = this.getUrlOfContent(card);
        return !util.isNullOrEmpty(link?.getAttribute("href")) && !card.querySelector("svg[data-tag='IconLock']");
    }
 
    getUrlOfContent(card) {
        return card.querySelector("a[data-tag='post-published-at']");
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    // Reuse chapter text from the feed. Only fallback requests need the delay.
    async fetchWebPageContent(page) {
        let dom;
        try {
            if (page.content_json_string) dom = this.jsonToHtml(page, page.sourceUrl);
        } catch {
            // Malformed feed data falls back to the individual post.
        }
        const body = dom?.querySelector(".content-body");
        if (!body || util.isElementWhiteSpace(body)) {
            return super.fetchWebPageContent(page);
        }
        page.rawDom = dom;
        delete page.error;
        return this.fetchImagesUsedInDocument(this.findContent(dom), page);
    }

    async fetchChapter(url) {
        let xhr = await HttpClient.wrapFetch(url);
        let postContent = xhr.responseXML.querySelector("div.patreon-post-content");
        if (postContent !== null) {
            let title = xhr.responseXML.querySelector("h1[data-tag='post-title']")
                || xhr.responseXML.querySelector("h1");
            return this.jsonToHtml({
                title: title?.textContent.trim() || xhr.responseXML.title || url,
                content: postContent.innerHTML
            }, url);
        }
        return this.jsonToHtml(PatreonParser.findPostAttributes(xhr.responseXML), url);
    }

    static findPostAttributes(dom) {
        let script = dom.querySelector("script#__NEXT_DATA__");
        if (script !== null) {
            let envelope = JSON.parse(script.textContent).props.pageProps.bootstrapEnvelope;
            return PatreonParser.envelopeToPostAttributes(envelope);
        }
        return PatreonParser.findPostAttributesInFlightData(dom);
    }

    static envelopeToPostAttributes(envelope) {
        let bootstrap = envelope.bootstrap || envelope.pageBootstrap;
        return bootstrap.post.data.attributes;
    }

    // Pages built with Next.js App Router no longer have __NEXT_DATA__.
    // Instead, data is streamed as React Server Components "flight" data
    // via inline <script>self.__next_f.push([1,"..."])</script> calls.
    static findPostAttributesInFlightData(dom) {
        let flight = PatreonParser.extractFlightData(dom);
        let envelope = util.locateAndExtractJson(flight, "\"bootstrapEnvelope\":");
        if (envelope === null) {
            throw new Error("Could not find post data in Patreon page");
        }
        let attributes = PatreonParser.envelopeToPostAttributes(envelope);
        for (let field of ["content", "content_json_string"]) {
            attributes[field] = PatreonParser.resolveFlightReference(flight, attributes[field]);
        }
        return attributes;
    }

    static extractFlightData(dom) {
        let startString = "self.__next_f.push(";
        return [...dom.querySelectorAll("script")]
            .map(el => el.textContent.trim())
            .filter(text => text.startsWith(startString))
            .map(text => {
                try {
                    return JSON.parse(text.slice(startString.length, text.lastIndexOf(")")));
                } catch {
                    return null;
                }
            })
            .filter(chunk => chunk?.[0] === 1 && typeof chunk[1] === "string")
            .map(chunk => chunk[1])
            .join("");
    }

    // Large strings are sent as separate "text" rows, e.g. "6e:T757d,<text>"
    // and referenced as "$6e". Row length is hex count of UTF-8 bytes.
    static resolveFlightReference(flight, value) {
        if (typeof value !== "string" || !value.startsWith("$")) {
            return value;
        }
        if (value.startsWith("$$")) {
            return value.substring(1);
        }
        let match = new RegExp("(^|\n)" + value.substring(1) + ":T([0-9a-f]+),").exec(flight);
        if (match === null) {
            return value;
        }
        let start = match.index + match[0].length;
        let byteCount = parseInt(match[2], 16);
        let end = start;
        while ((0 < byteCount) && (end < flight.length)) {
            let codePoint = flight.codePointAt(end);
            byteCount -= (codePoint < 0x80) ? 1 : (codePoint < 0x800) ? 2 : (codePoint < 0x10000) ? 3 : 4;
            end += (0xFFFF < codePoint) ? 2 : 1;
        }
        return flight.substring(start, end);
    }

    jsonToHtml(json, url) {
        // Build in a detached document so only the image collector downloads images.
        const {dom: document, content: chapter} = Parser.makeEmptyDocForContent(url);
        let header = document.createElement("h1");
        header.textContent = json.title;
        chapter.append(header);
        if (json.image) {
            let img = document.createElement("img");
            img.src = json.image.url;
            chapter.append(img);
        }
        let content;
        if (json.content)
        {
            content =  "<div>" + json.content + "</div>";
        }
        else if (json.content_json_string)
        {
            const makeLink = (href, label) => {
                const link = document.createElement("a");
                if (href) link.href = href;
                link.textContent = label || link.hostname;
                return link;
            };

            const tiptapToHtml = (node) => {
                if (!node) return null;

                // 1. Handle Text Nodes (Returns a Text Node or Span)
                if (node.type === "text") {
                    let root;
                    if (node.marks) {
                        // If there are marks, we build them nested
                        root = document.createElement("span");
                        let current = root;
                        node.marks.forEach(mark => {
                            let wrapper;
                            switch (mark.type) {
                                case "bold":
                                    wrapper = document.createElement("strong");
                                    break;
                                case "italic":
                                    wrapper = document.createElement("em");
                                    break;
                                case "underline":
                                    wrapper = document.createElement("u");
                                    break;
                                // WebToEpub converts <s> to strikethrough styling in the EPUB.
                                case "strike":
                                    wrapper = document.createElement("s");
                                    break;
                                case "link":
                                    wrapper = document.createElement("a");
                                    wrapper.href = mark.attrs.href;
                                    wrapper.target = mark.attrs.target;
                                    break;
                                default:
                                    wrapper = document.createElement("span");
                                    console.error(`Unsupported mark type: "${mark.type}"`);
                            }
                            current.appendChild(wrapper);
                            current = wrapper;
                        });
                        current.textContent = node.text; // Safety here
                        return root;
                    } else {
                        // No marks? Just return a plain text node
                        return document.createTextNode(node.text);
                    }
                }

                // 2. Handle Block Types
                let element;
                switch (node.type) {
                    case "doc":
                        element = document.createElement("div");
                        element.className = "content-body";
                        break;

                    case "caption":
                    case "paragraph":
                    case "heading":
                        element = document.createElement(node.type === "heading" ? `h${node.attrs?.level || 3}` : "p");
                        if (node.attrs?.nodeTextAlignment) {
                            element.style.textAlign = node.attrs.nodeTextAlignment;
                        }
                        break;

                    case "bulletList":
                        element = document.createElement("ul");
                        break;
                    
                    case "orderedList":
                        element = document.createElement("ol");
                        if (node.attrs?.order != null) element.start = node.attrs.order;
                        break;

                    case "listItem":
                        element = document.createElement("li");
                        break;

                    case "cta":
                        element = document.createElement("div");
                        if (node.attrs.caption) element.append(node.attrs.caption, document.createElement("br"));
                        element.append(makeLink(node.attrs.button_link, node.attrs.button_text));
                        return element;

                    case "customImage":
                    case "image": {
                        const {src, alt, caption} = node.attrs;
                        if (!src) return null;
                        const block = node.type === "customImage" || node.attrs.node_type === "block";
                        const image = document.createElement("img");
                        image.src = src;
                        image.alt = alt || caption || "";
                        element = document.createElement(block ? "figure" : "span");
                        element.append(image);
                        // A wrapping link makes WebToEpub fetch the destination as an image.
                        const link = node.attrs.link || node.attrs.customLink;
                        if (link) element.append(makeLink(link));
                        if (caption) {
                            const label = document.createElement(block ? "figcaption" : "span");
                            label.textContent = caption;
                            element.append(label);
                        }
                        return element;
                    }

                    case "blockquote":
                        element = document.createElement("blockquote");
                        break;
                    
                    case "codeBlock": {
                        let pre = document.createElement("pre");
                        element = document.createElement("code");
                        pre.appendChild(element);

                        if (node.content) {
                            node.content.forEach(childNode => {
                                const child = tiptapToHtml(childNode);
                                if (child) element.appendChild(child);
                            });
                        }
                        return pre;
                    }
                    case "hardBreak":
                        return document.createElement("br");
                    case "horizontalRule":
                        return document.createElement("hr");

                    default:
                        element = document.createElement("span");
                        break;
                }

                // 3. Recursive Step: Append children as actual DOM Nodes
                if (node.content) {
                    node.content.forEach(childNode => {
                        const childElement = tiptapToHtml(childNode);
                        if (childElement) {
                            element.appendChild(childElement);
                        }
                    });
                } else if (node.type === "paragraph") {
                    // Preserve empty paragraphs without adding blank lines for dividers.
                    element.textContent = "\u00A0";
                }

                return element;
            };
            content = tiptapToHtml(JSON.parse(json.content_json_string));
        }
        content = util.sanitize(content)
            .querySelector("div");
        // Preserve dividers when WebToEpub removes empty divs from Patreon's HTML.
        for (const div of content.querySelectorAll("div:has(hr)")) {
            if (util.isElementWhiteSpace(div)) util.flattenNode(div);
        }
        chapter.append(content);
        return document;
    }

    // EPUB 2 uses XHTML 1.1. Normalize both the HTML and JSON paths after image replacement.
    convertRawDomToContent(page) {
        const content = super.convertRawDomToContent(page);
        if (this.userPreferences.createEpub3.value) return content;

        util.removeChildElementsMatchingSelector(content, "style");
        for (const node of content.querySelectorAll("figure, figcaption")) {
            util.convertElement(node, content.ownerDocument.createElement("div"));
        }
        for (const list of content.querySelectorAll("ol[start]")) {
            list.firstElementChild?.style.setProperty("counter-increment", "list-item " + list.start);
            list.removeAttribute("start");
        }
        for (const node of content.querySelectorAll("*")) {
            for (const key in node.dataset) delete node.dataset[key];
        }
        for (const img of content.querySelectorAll("img:not([alt])")) img.alt = "";
        return content;
    }

    // Use the creator's name for title and author, skipping the "Recent posts" heading.
    extractTitleImpl(dom) {
        const heading = dom.querySelector(this.isCollectionList(dom) ? "h1" : "h1[data-tag='post-title']");
        return (heading?.textContent.trim() || this.extractAuthor(dom)) + " Patreon";
    }

    extractAuthor(dom) {
        const creator = dom.querySelector("[data-tag^='creator-info-'] a")?.textContent.trim();
        if (creator) return creator;
        if (this.isCollectionList(dom)) return this.extractCollectionAuthor(dom);
        return Parser.extractTitleDefault(dom)?.match(/^(.+) \| Posts \| Patreon$/)?.[1]
            || dom.querySelector("h1")?.textContent.trim() || super.extractAuthor(dom);
    }

    extractCollectionAuthor(dom) {
        let title = dom.querySelector("h1");
        let parent = title.parentNode;
        while (parent.querySelector("a") == null) {
            parent = parent.parentNode;
        }
        return parent.querySelector("a")?.textContent ?? "Not Found";
    }

    // Use creator or collection artwork for the cover, avoiding commenter avatars.
    findCoverImageUrl(dom) {
        if (this.isCollectionList(dom)) {
            return this.extractCollectionCover(dom);
        }
        return util.getFirstImgSrc(dom, "[data-tag='creator-header'] picture")
            || util.getFirstImgSrc(dom, "[data-tag^='creator-info-'] a img")
            || dom.querySelector("meta[property='og:image']")?.content
            || util.getFirstImgSrc(dom, "picture:not([data-tag='post-card'] picture)");
    }

    extractCollectionCover(dom) {
        const property = "--CollectionCoverPhoto-foregroundPhotoBackgroundImage";
        const cover = dom.querySelector(`[style*='${property}']`)?.style.getPropertyValue(property);
        return cover?.match(/^url\(["']?(https?:\/\/.+?)["']?\)$/)?.[1]
            ?? [...dom.querySelectorAll("div[src]")].at(-1)?.getAttribute("src") ?? null;
    }

    isCollectionList(dom) {
        return new URL(dom.baseURI).pathname.startsWith("/collection/");
    }

    isCondensedView(dom) {
        let url = new URL(dom.baseURI);
        return url.searchParams.get("view") === "condensed";
    }
}
