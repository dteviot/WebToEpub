"use strict";

parserFactory.register("zenithtls.com", () => new ZenithtlsParser());

class ZenithtlsParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 500;
        this.hkdfParams = null;
    }

    extractNovelId(dom) {
        let parsed = new URL(dom.baseURI);
        let parts = parsed.pathname.split("/").filter(Boolean);
        let id = parts[parts.length - 1] || "";
        return id.replace(/#google_vignette.*$/, "");
    }

    async getChapterUrls(dom, chapterUrlsUI) {
        let id = this.extractNovelId(dom);
        let allChapters = [];
        let page = 1;
        let limit = 100;
        let total = Infinity;

        while (allChapters.length < total) {
            let url = `https://www.zenithtls.com/api/chapter?novelId=${encodeURIComponent(id)}&limit=${limit}&page=${page}`;
            let data = (await HttpClient.fetchJson(url)).json;
            let batch = data?.chapters || [];
            if (typeof data?.total === "number") {
                total = data.total;
            }
            if (batch.length === 0) {
                break;
            }
            let partialList = batch.map(a => ({
                sourceUrl: "https://www.zenithtls.com/chapter/" + a.id,
                title: a.title,
                isIncludeable: (a.price == 0 || a.price == null)
            }));
            allChapters.push(...partialList);
            if (chapterUrlsUI) {
                chapterUrlsUI.showTocProgress(partialList);
            }
            if (batch.length < limit) {
                break;
            }
            page++;
            await this.rateLimitDelay();
        }
        return allChapters;
    }
    
    async loadEpubMetaInfo(dom) {
        let id = this.extractNovelId(dom);
        let bookinfo = (await HttpClient.fetchJson("https://www.zenithtls.com/api/novels/" + encodeURIComponent(id))).json;
        this.title = bookinfo?.title;
        this.author = bookinfo?.translator?.username;
        this.tags = bookinfo?.tags;
        this.description = bookinfo?.synopsis;
        let coverUrl = bookinfo?.cover?.url;
        this.img = coverUrl ? new URL(coverUrl, "https://www.zenithtls.com/").href : "";
        return;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl() {
        return (this.title!=null)?this.title:"";
    }

    extractAuthor() {
        return (this.author!=null)?this.author:"";
    }

    extractSubject() {
        return Array.isArray(this.tags) ? this.tags.join(", ") : "";
    }

    extractDescription() {
        return (this.description!=null)?this.description.trim():"";
    }

    findCoverImageUrl() {
        return this.img;
    }
    
    async fetchChapter(url) {
        let dom = (await HttpClient.wrapFetch(url)).responseXML;
        let scripts = [...dom.querySelectorAll("script")].map(s => s.textContent || "");
        let pushes = this.extractNextFlightPushes(scripts);
        let combined = pushes.join("");

        let sealedMatch = combined.match(/"title":"((?:\\.|[^"\\])*)","chapterNumber":(\d+),"sealedContent":(\{[^}]+\})/);
        if (!sealedMatch) {
            throw new Error(`Could not find sealed chapter content on ${url}`);
        }

        let chapterTitle = JSON.parse("\"" + sealedMatch[1] + "\"") || `Chapter ${sealedMatch[2]}`;
        let sealed = JSON.parse(sealedMatch[3]);
        let payload = sealed.d;
        if (typeof payload === "string" && payload.startsWith("$")) {
            payload = this.resolveFlightRef(pushes, combined, payload.slice(1));
        }

        if (!this.hkdfParams) {
            this.hkdfParams = await this.loadHkdfParams(dom, url);
        }

        let lexicalJson = await this.decryptSealedContent(sealed.s, sealed.iv, payload, this.hkdfParams);
        return this.buildChapterFromLexical(lexicalJson, chapterTitle, url);
    }

    extractNextFlightPushes(scripts) {
        let pushes = [];
        let re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
        for (let text of scripts) {
            if (!text.includes("self.__next_f.push(")) {
                continue;
            }
            re.lastIndex = 0;
            let match;
            while ((match = re.exec(text)) !== null) {
                try {
                    pushes.push(JSON.parse("\"" + match[1] + "\""));
                } catch {
                    // ignore malformed flight chunk
                }
            }
        }
        return pushes;
    }

    resolveFlightRef(pushes, combined, refId) {
        let escapedId = refId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        let chunkRe = new RegExp(`(?:^|\\n)${escapedId}:T([0-9a-f]+),`, "m");

        // Search per-push first so chunks not preceded by '\n' still match at start of push
        for (let i = 0; i < pushes.length; i++) {
            let match = chunkRe.exec(pushes[i]);
            if (match) {
                let byteLen = parseInt(match[1], 16);
                let tail = pushes[i].slice(match.index + match[0].length) + pushes.slice(i + 1).join("");
                return tail.slice(0, byteLen);
            }
        }

        // Fallback: inline JSON string reference (e.g. 1e:"<payload>")
        let strRe = new RegExp(`(?:^|\\n)${escapedId}:"((?:\\\\.|[^"\\\\])*)"`, "m");
        for (let push of pushes) {
            let strMatch = strRe.exec(push);
            if (strMatch) {
                return JSON.parse("\"" + strMatch[1] + "\"");
            }
        }

        let combinedMatch = chunkRe.exec(combined);
        if (combinedMatch) {
            let byteLen = parseInt(combinedMatch[1], 16);
            let start = combinedMatch.index + combinedMatch[0].length;
            return combined.slice(start, start + byteLen);
        }

        throw new Error(`Could not resolve Next.js flight reference $${refId}`);
    }

    async loadHkdfParams(dom, chapterUrl) {
        let origin = new URL(chapterUrl).origin;
        let htmlTexts = [
            ...[...dom.querySelectorAll("script[src]")].map(s => s.getAttribute("src") || ""),
            ...[...dom.querySelectorAll("script")].map(s => s.textContent || "")
        ];
        let bundlePath = null;
        for (let text of htmlTexts) {
            let match = text.match(/static\/chunks\/app\/\(chapter\)\/chapter\/[^"\\\s]+\.js/);
            if (match) {
                bundlePath = match[0];
                break;
            }
        }
        if (!bundlePath) {
            throw new Error("Could not locate ZenithTLs chapter script bundle");
        }
        let bundleUrl = `${origin}/_next/${bundlePath}`;
        let js = await HttpClient.fetchText(bundleUrl);
        let keyMatch = js.match(/importKey\("raw",[^.]+\.encode\("([^"]+)"\),"HKDF"/);
        let infoMatch = js.match(/info:[^.]+\.encode\("([^"]+)"\)/);
        if (!keyMatch || !infoMatch) {
            throw new Error("Could not extract chapter decryption parameters from ZenithTLs bundle");
        }
        return { keyMaterial: keyMatch[1], info: infoMatch[1] };
    }

    base64UrlToBytes(str) {
        let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
        b64 += "=".repeat((4 - (b64.length % 4)) % 4);
        let bin = atob(b64);
        let bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return bytes;
    }

    async decryptSealedContent(saltB64, ivB64, dataB64, hkdfParams) {
        let encoder = new TextEncoder();
        let baseKey = await crypto.subtle.importKey(
            "raw",
            encoder.encode(hkdfParams.keyMaterial),
            "HKDF",
            false,
            ["deriveKey"]
        );
        let aesKey = await crypto.subtle.deriveKey(
            {
                name: "HKDF",
                hash: "SHA-256",
                salt: this.base64UrlToBytes(saltB64),
                info: encoder.encode(hkdfParams.info)
            },
            baseKey,
            { name: "AES-GCM", length: 256 },
            false,
            ["decrypt"]
        );
        let plainGz = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: this.base64UrlToBytes(ivB64) },
            aesKey,
            this.base64UrlToBytes(dataB64)
        );
        let stream = new Blob([plainGz]).stream().pipeThrough(new DecompressionStream("gzip"));
        let gunzipped = new Uint8Array(await new Response(stream).arrayBuffer());
        return JSON.parse(new TextDecoder().decode(gunzipped));
    }

    buildChapterFromLexical(lexicalJson, chapterTitle, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        let h1 = newDoc.dom.createElement("h1");
        h1.textContent = chapterTitle;
        newDoc.content.appendChild(h1);

        let children = lexicalJson?.root?.children || [];
        let firstParagraph = true;
        for (let block of children) {
            let blockText = this.extractLexicalNodeText(block);
            if (!blockText.trim()) {
                continue;
            }
            let lines = blockText.split(/\n+/);
            for (let line of lines) {
                let trimmed = line.trim();
                if (!trimmed) {
                    continue;
                }
                if (firstParagraph && trimmed === chapterTitle.trim()) {
                    firstParagraph = false;
                    continue;
                }
                firstParagraph = false;
                let p = newDoc.dom.createElement("p");
                p.textContent = trimmed;
                newDoc.content.appendChild(p);
            }
        }
        return newDoc.dom;
    }

    extractLexicalNodeText(node) {
        if (!node) {
            return "";
        }
        if (node.type === "linebreak") {
            return "\n";
        }
        if (typeof node.text === "string") {
            return node.text;
        }
        if (Array.isArray(node.children)) {
            return node.children.map(child => this.extractLexicalNodeText(child)).join("");
        }
        return "";
    }
}
