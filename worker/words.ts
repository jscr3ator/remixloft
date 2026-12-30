/*
 * Refuses slurs and sexual words in anything other people can see. Ordinary swearing is allowed: this is a music site.
 * WHOLE words must stand alone, so "cocktail", "Scunthorpe" and "raccoon" are fine. INSIDE words are caught anywhere,
 * because nothing innocent contains them apart from OK.
 */
const INSIDE = "nigger nigga faggot wetback beaner towelhead raghead sandnigger tranny shemale pornhub onlyfans blowjob handjob rimjob creampie gangbang deepthroat masturbat dildo cumshot heilhitler siegheil whitepower pussy bukkake childporn kiddieporn pedophil paedophil".split(" ");
const WHOLE = "fag fags kike kikes spic spics chink chinks gook gooks coon coons darkie darkies paki pakis gypo tranny trannies dyke dykes retard retards retarded negroid nigra nig nigs porn porno porns pornos pornography pornographic nude nudes nudity nsfw hentai milf milfs boobs boob boobies tits titties titty penis penises vagina vaginas dick dicks cock cocks cunt cunts cum cumming jizz clit clitoris horny orgasm orgasms anal anus buttplug boner boners slut sluts whore whores erotic erotica camgirl camgirls incest bestiality rape rapes raped raping rapist rapists molest molested pedo pedos paedo loli lolicon".split(" ");
const OK = /snigger|niggard|pussycats?|pussyfoot/g;

const LOOKS: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i", "|": "i", "€": "e", а: "a", е: "e", о: "o", р: "p", с: "c", х: "x", і: "i", у: "y", к: "k", ѕ: "s" };
/** "bad" becomes b+a+d+, so stretched letters match but "Niger" doesn't match a word with two g's. */
const stretch = (w: string) => w.replace(/(.)\1*/g, (run, ch: string) => (run.length > 1 ? `${ch}{${run.length},}` : `${ch}+`));
const inside = new RegExp(INSIDE.map(stretch).join("|"));
const whole = new RegExp(`^(?:${WHOLE.map(stretch).join("|")})$`);

const plain = (s: string) => s.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "");
const look = (s: string) => [...s].map((c) => LOOKS[c] ?? c).join("");
const hit = (word: string) => { const w = word.replace(OK, ""); return whole.test(w) || inside.test(w); };

/** The first word in the text that isn't allowed, or null. */
export function badWord(text: string): string | null {
  const t = plain(text);
  for (const raw of t.split(/\s+/)) {
    // Names like SomeWord_99 are checked as "some" and "word" too.
    const parts = [raw, ...raw.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").split(/[^\p{L}\p{N}@$!|€]+| /u)];
    for (const part of parts) {
      const w = part.toLowerCase(), letters = w.replace(/[^\p{L}]/gu, "");
      for (const x of [w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""), look(w).replace(/[^\p{L}]/gu, ""), look(w.replace(/[!|\d]+$/, "")).replace(/[^\p{L}]/gu, "")]) if (x && hit(x)) return raw;
      if (letters && inside.test(letters.replace(OK, ""))) return raw;
    }
  }
  // Letters spaced or dotted out one at a time.
  for (const [run] of t.toLowerCase().matchAll(/(?<![\p{L}\p{N}])(?:[\p{L}\p{N}@$!][\s._*-]+){2,}[\p{L}\p{N}@$!](?![\p{L}\p{N}])/gu)) if (hit(look(run).replace(/[^\p{L}]/gu, ""))) return run;
  const phrase = look(t.toLowerCase()).replace(/[^\p{L}]+/gu, " ");
  return /\b(?:heil hitler|sieg heil|white power|child porn|gas the jews|kill all (?:jews|blacks|gays|muslims|whites|asians|women))\b/.exec(phrase)?.[0] ?? null;
}
export const hidden = (w: string) => `${w[0]}${"*".repeat(Math.min(6, Math.max(2, w.length - 1)))}`;
