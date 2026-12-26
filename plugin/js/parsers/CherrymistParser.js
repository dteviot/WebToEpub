"use strict";

parserFactory.register("cherrymist.cafe", () => new CherrymistParser());

class CherrymistParser extends Parser {
    constructor() {
        super();
        this.minimumThrottle = 5000;
        this.seriesData = null;
        this.chapterIdMap = new Map();
    }

    extractStorySlug(urlString) {
        let segments = new URL(urlString).pathname.split("/").filter(Boolean);
        let storyIdx = segments.indexOf("story");
        if (storyIdx !== -1 && segments[storyIdx + 1]) {
            if (segments[storyIdx + 1] === "beta" && segments[storyIdx + 2]) {
                return decodeURIComponent(segments[storyIdx + 2]);
            }
            return decodeURIComponent(segments[storyIdx + 1]);
        }
        return decodeURIComponent(segments[segments.length - 1]);
    }

    async fetchApiJson(path) {
        let options = {
            method: "GET",
            credentials: "include",
            headers: {
                "Accept": "application/json"
            }
        };
        return (await HttpClient.fetchJson(`https://cherrymist.cafe/api${path}`, options)).json;
    }

    async loadEpubMetaInfo(dom) {
        let slug = this.extractStorySlug(dom.baseURI);
        this.seriesData = await this.fetchApiJson(`/series/${encodeURIComponent(slug)}`);
    }

    async getChapterUrls(dom) {
        if (!this.seriesData) {
            await this.loadEpubMetaInfo(dom);
        }
        let chapterJson = await this.fetchApiJson(`/chapters?series_id=${encodeURIComponent(this.seriesData.id)}`);
        this.chapterIdMap.clear();
        return (chapterJson ?? []).map((chapter) => {
            let sourceUrl = `https://cherrymist.cafe/chapter/${chapter.slug}`;
            this.chapterIdMap.set(sourceUrl, chapter.id);
            let isFree = chapter.price_type === "free"
                && chapter.status === "published"
                && !chapter.is_locked;
            return {
                sourceUrl,
                title: chapter.title,
                isIncludeable: isFree
            };
        });
    }

    async fetchChapter(url) {
        let chapterId = this.chapterIdMap.get(url);
        if (!chapterId) {
            throw new Error(`Could not resolve chapter ID for URL: ${url}`);
        }
        let chapter = await this.fetchApiJson(`/chapters/${encodeURIComponent(chapterId)}`);
        if (chapter.bodyWithheld) {
            throw new Error(`Chapter "${chapter.title}" content is withheld behind a client-side protection gate.`);
        }
        let cipher = chapter.cipher;
        chapter.content = this.decipherContent(chapter.content || "", cipher);
        chapter.foreword = this.decipherContent(chapter.foreword, cipher);
        chapter.afterword = this.decipherContent(chapter.afterword, cipher);
        return this.buildChapter(chapter, chapter.content, url);
    }

    // The site obfuscates chapter text with a substitution "font cipher":
    // every Latin letter is replaced by one of 256 Private Use Area code points
    // (U+E000..U+E0FF) and /fonts/cipher/<family>-<style>-<seed>.woff2 renders
    // them back as letters. Each string below is the mapping for one seed:
    // character i is the letter displayed for code point U+E000 + i.
    // Tables were derived by matching the cipher font glyph outlines against
    // the original Open Sans glyphs (seeds 0..15 are served by the site).
    static CIPHER_TABLES = [
        "lrtjttdQRofisoelnohosassbwehJihzaBhoutilafaiobetneZmwGttPoIUaoarenOLrkeertrCeilaaMhlfvetuothXtqneieesswgcKTbsnctepisuicngdaaVrnsltesnmtxwhrigErdoiprhlerfeodeciAcdaenmahgotuNnateeddaklgymottcfrpnehessryalDnrsmpohteamiyounuvnhiSaFiohWahteiaosYnweddnrdeHiyyst",
        "etcasvneCaocwebotclilJheitVsrodtKFMgyfselnmeowkaohtzWeOhruestsmlaiBrtoiZulrhnqnforfoomLiayheesnusinQiipfijhdTaEtgtetntRmoPoGnwieundIiirhydpetdmatstUdroetdtaadYlleerewhrhAedNHacetehnynotsrahhhavDiernihaSubeXercfamrgaxsasoosneksygdeuaipcpbritnastgowlalentons",
        "CtJccIudjfkasgpqaungdttaxgodfiltsndrtQpglseBcotdeEsnncthhenetittFVweYeloinnpDateGlnsnaoanedldhcAnfaweenahyhekiuarpdeoZthtallrKbtfssetevenaubaiehewdwXliossmriumsnywtofiaosLyynrhoNsiiOtnishrrmzHrtmiMoeebuhotleerTayahrsmdhoeaUrWhaPvocgseoitroooeiSitRhiaarreem",
        "AtlKohadlflaeavaeavRyunonnhnussnJroQiinTtetLgarisdsoaoDabrOcoVwqecdiftnoepSseeNtmailaooeisPusmcWsoinFtgMryeXrtaidywemetbdnahhhgUpErhinneeophztitorYsofeoylekwoHkeaaedhomhruwbcfeuntGpreeitliwlrIcetatyeemgnfatinirsdmxdhaajtssnthZdedertsgeitsrBCuhnlthtchoarlsi",
        "ntPtatngHshhatbrmtkpiaroQvylaoeissnfblhmsefraFVstdIiaterwotmetedarnooOheneysahGwplkjmwnetcJsenlsartcnhtUolaigiYsolnoaebatthpdheotnsomAitadaSfiryodidrgneuesLafdXeEnheirxMZropoednenlcdWerfwiemhorhBcretiiauaeoqcngwzRtsCieteTlNuoauuthicsDsuryKsyoeeidvehnhliagt",
        "acarMsatsnraeuprHtyttohluesrsavayhrensidttewehhfoGlFBNnWmuCosLkItiitkeernoeYeoniidrystsmrpgctmbtsannuSaedopeeejVTuchcniealhesimOZeanrigllrctdgnrhbhalimdaPahqthigncrynReodlohossedoettoiyQUnfetxnaiwttJiDlnootfebrevmwlofaarpsdXiteKdiAsgewefEhhedontaoawzaihosu",
        "gneriilienCacloynmnhshafhsnhiatclcabsBmhooLDstghoeneyarpafnlOrnsJtathtemoioericeeSmrthepHdshcomlbieoqhnuywoefigIhicteiavdotmUisirdenpeaaQGefdettaFootnsnoretnvAkKeYrjufilneipsdtryauTdtaubolguozEeRxtekldortaunhehestswaswrZaoadnhtaVgtresielNwerMrXsWydwdstitaP",
        "ofrirridaotDsgsenpldrfdlrthitrelcnsiohugshtkneHsdonwoenSoogBuaiahesenKspyaeorgaRutdhohbeeanFotdiwsOhigicsnpsnhnVheyttlketersrdpesndZoaWtsrhcniaoeweerjtfXvdyUeccfaCzLmnnmuttMaomrittemotuixawheGabvQAattoinysymetaoroYfieIhhrmatiNTulbelqaasthielaweJaldcPinEeel",
        "wletotniraytoaqrnvliolgrkaueLyVthashtthgCtlflnrtdZregtthclscthterusrtdfefibresiacenJhuSepednomotwttyatiHeespanQxuOrmhainehhheGuworkebdovshaodaecmoewfiraeDhndieseThtXUgdrainoIecjoiWpoaefiAnydeybsPessnismeapcnumaeKrEtaYstoiatrinlnooBddoRswsnmasozFigeaNihllnM",
        "ekalraolooyuemnCvtljsnsrybVslnLcYrfMXlatremiaaDdJnpeEhiewdaeGOcgtwmantoaledstslaQhIbngidetrhtusethnrelidoqiaydisatoipnfaehteweohssurthxdesdkiemoeheweaauigFstmiheelcRormffursnaTieoaectoetsnStobortBhhcrfWscieoawhytodZnsttvnoonheainagzHrreinhpitnKNpPtigAryduU",
        "tsEunattoopphingisfavlKsijxcdthitloaedfoZhntBonthemcsuoayilwhRhfwhtnnsdDVtarthrugneOslenymtbteanlrssefaoimeQFnirpbfeshHbrpcarrdirirPiAoaScrsmsandthiaiowGaMvalLoauehaehcetIeydgoaeiagaTrogezenqrcemXdedtiYldoeiehishsweWeeokotntynewttJdraNenoutneeCtousmslkrlyU",
        "intheZredADelneGreocfaeptateeeohIeftmrngrewyuekhXdctCgpgnheingsonaicnslhhdweoosztelioablataaSsotHUPsatOsiytlYnMnreiRwcrsmntstrierJeuhdsaxahhfetbLerlrmnauiyqdlyiwobasttowNEiedshhofodserlkrejruyhfKiieaiiimttWdalsovsdpnFvtBmramnaonsdQottogoccnhtpaVinuaaueoheT",
        "hotedemlooWeahJiayvhyolpfVhihfhNnahrymgletnesonhqlrioanmgGdnmAieetteeasuaYalersevededutdwzrHmtpIeutacothrlbtRawnacednelosUgthriesoeiguPcanparnydhwKdjsunCifsoaBXfabaoiowlhcQeLtstnineehsttdcstterahasrrerMknattnioowislOoZbeFEysniosrfdirgtneTitcmSisioterDkaxpu",
        "odMsGtmtKdwdNTagnawctdraohhlabtmnrjoJsnlaezDeidneeiuotkawnotHedhlehoyebsefisncraXpanrnoetiteerlrenlegmerdesxiepebdorwhnBotusZchnsgrfoenduidstichaaqteAmaoWPhleVtnoiaattoQoeuemtrahutsrthifvsssavkengrsnnpleiargspoftFihaOhhlEtSsheltuyCiaitcYaUoIyiowRiymLrefyic",
        "etpictwedrniuoJhureoiRPtIsosrTinsuoEbchorleZeexAndadoauisctsnoHnMolmKenwvrehUtetiBgelgphdahataotfnasYiayvamLoiahsWfjeeltggituOltpuenhrreobeicnaafetwktnohefnshhtyipedgnQesneitkmcsdGyqhsesaoroaaoNsacaSeyzsdmaitFhdttfnmnmdhsryrhCliarirrwteeditelDwlonoeaVbXlrt",
        "ooayeicoeaeocThwcoselxmhtitshdeeFsknudiieaLOlEteopiaaYtnhidjneyiebRsftocucmnseoanantaaQwdfhGsnPbogpVeiiesWndrelihrptZduKtSuwagCegarDsemliorihyatraieeodtclIqtogytMsvsrnedshbrtlryJhaieeHfeoAuogtsNedtsiUnwhpltudinawmfoohfleXhrtlvamskaanntrrnnhtrsmnotBrthazeer"
    ];

    decipherContent(content, cipher) {
        if (!content || !cipher || cipher.seed == null) {
            return content;
        }
        let table = CherrymistParser.CIPHER_TABLES[Number(cipher.seed)];
        if (!table) {
            throw new Error(
                `Chapter content is font-ciphered with unknown seed ${cipher.seed} (/fonts/cipher/opensans-regular-${cipher.seed}.woff2). The parser's cipher tables need updating.`
            );
        }
        return content.replace(/[\uE000-\uE0FF]/g, ch => table[ch.charCodeAt(0) - 0xE000]);
    }

    buildChapter(chapter, contentHtml, url) {
        let newDoc = Parser.makeEmptyDocForContent(url);
        if (chapter.title) {
            let heading = newDoc.dom.createElement("h1");
            heading.textContent = chapter.title;
            newDoc.content.appendChild(heading);
        }
        if (chapter.foreword) {
            let foreword = util.sanitize(chapter.foreword);
            util.moveChildElements(foreword.body, newDoc.content);
        }
        let sanitized = util.sanitize(contentHtml);
        util.moveChildElements(sanitized.body, newDoc.content);
        if (chapter.afterword) {
            let afterword = util.sanitize(chapter.afterword);
            util.moveChildElements(afterword.body, newDoc.content);
        }

        newDoc.content.querySelectorAll("[style]").forEach(el => el.removeAttribute("style"));
        util.removeChildElementsMatchingSelector(newDoc.content, "span[class^='tx-']");
        return newDoc.dom;
    }

    findContent(dom) {
        return Parser.findConstructedContent(dom);
    }

    extractTitleImpl(dom) {
        return dom.querySelector(".text-3xl");
    }

    extractDescription(dom) {
        return dom.querySelector(".rich-content").textContent.trim();
    }
}