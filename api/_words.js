// Shared bad-language check for the Idea Box (files starting with "_" are not routes on Vercel).
// The page has a copy of this logic for instant feedback; this one is the one that counts.
//
// How it works:
//  1. normalise: lowercase, strip accents, undo leetspeak (4→a, 3→e, 0→o, $→s, @→a…), squash repeated letters
//  2. whole words are checked against BAD (so "hell" is caught but "hello" is not)
//  3. letters spelled out with gaps ("f u c k", "f.u.c.k") are joined and checked
//  4. inside each word, STRONG words are matched as substrings ("motherf***ing")
//  5. a few masked spellings ("f*ck", "sh!t") are matched by pattern

const BAD = ['fuck', 'fuk', 'fck', 'shit', 'sht', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'ass', 'arse', 'asshole', 'arsehole', 'bastard', 'slut', 'whore',
  'fag', 'faggot', 'nigger', 'nigga', 'retard', 'retarded', 'twat', 'wank', 'wanker', 'bollocks', 'prick', 'motherfucker', 'dildo', 'porn', 'porno', 'penis',
  'vagina', 'cum', 'jizz', 'rape', 'raped', 'rapist', 'nazi', 'hitler', 'kys', 'spic', 'chink', 'kike', 'tranny', 'dyke', 'coon', 'gook', 'wetback', 'beaner',
  'damn', 'dammit', 'goddamn', 'crap', 'piss', 'pissed', 'tits', 'titty', 'boob', 'boobs', 'sex', 'sexy', 'nude', 'nudes', 'naked', 'horny', 'hentai', 'milf',
  'anal', 'orgasm', 'skank', 'douche', 'douchebag', 'hell', 'bloody', 'bugger', 'bellend', 'tosser', 'shag', 'smut', 'stfu', 'wtf', 'lmfao',
  'killyourself', 'suicide', 'terrorist', 'molest', 'pedo', 'paedo', 'incest', 'bj', 'blowjob', 'handjob', 'semen', 'erection', 'thot', 'simp'];
const STRONG = ['fuck', 'shit', 'cunt', 'nigger', 'nigga', 'faggot', 'motherfuck', 'bitch', 'whore', 'slut', 'rapist', 'dildo', 'pussy', 'asshole', 'wanker',
  'retard', 'porn', 'hentai', 'jizz', 'blowjob', 'handjob', 'dickhead', 'bullshit', 'goddamn', 'killyourself', 'pedophile', 'molest'];
const PATTERNS = [/\bf[\W_*u]{1,3}c?k/, /\bs[\W_*h]{1,2}[i*!1][\W_*]?t\b/, /\bb[\W_*i!1]{1,2}tch/, /\bc[\W_*u]{1,2}nt\b/, /\bn[\W_*i1!]{1,2}gg/, /\ba[\W_*s$]{1,2}hole/];
const LEET = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '8': 'b', '9': 'g', '+': 't' };
const squash = w => w.replace(/(.)\1+/g, '$1');
const BADSET = new Set(BAD), BADSQ = new Set(BAD.map(squash));
const STRONGS = [...new Set([...STRONG, ...STRONG.map(squash)])];

function isBad(text) {
  const raw = String(text || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  if (PATTERNS.some(p => p.test(raw))) return true;
  const plain = raw.replace(/[0-9!|@$+]/g, c => LEET[c] || c);
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  // squashing only applies to words that had repeated letters ("fuuuck"), so plain "as" isn't mistaken for "ass"
  const check = w => { const q = squash(w); return BADSET.has(w) || (q !== w && BADSQ.has(q)) || STRONGS.some(s => w.includes(s) || (q !== w && q.includes(s))); };
  if (words.some(check)) return true;
  // runs of single letters: "f u c k", "s.h.i.t"
  let run = '';
  for (const w of [...words, '--']) {
    if (w.length === 1) { run += w; continue; }
    if (run.length > 1 && (check(run) || BAD.some(b => b.length > 2 && run.includes(b)))) return true;
    run = '';
  }
  return false;
}

module.exports = { isBad };
