// The account's voice. Edit freely: this is the file to touch if the captions
// or hashtags ever feel off. CAPTION_STYLE in settings.txt picks which caption
// style is used (title, note or none).

// Hashtags. Every post gets BASE_HASHTAG (#DrownedArcadia by default) plus one more
// (two more when CAPTION_STYLE=none). The extra tag comes from the image's finish
// about half the time, so a storybook picture never gets #PreRaphaelite, and from
// its level the rest of the time. Kept small on purpose: X's automation rules
// frown on hashtag stuffing.
export const TAGS = {
  1: ['#romanticacademia', '#victorian', '#cottagecore'],
  2: ['#hauntology', '#liminal', '#abandoned', '#romanticacademia', '#victorian'],
  3: ['#hauntology', '#dreamcore', '#weirdcore', '#folkhorror', '#liminal'],
};

export const FINISH_TAGS = {
  'Oil painting': ['#PreRaphaelite', '#oilpainting'],
  'Storybook illustration': ['#fairytale', '#storybookillustration'],
  // Dec 18 (her picks): #naturalhistory and #scientificillustration added.
  'Botanical plate': ['#botanicalillustration', '#botanicalart', '#naturalhistory', '#scientificillustration'],
  'Art Nouveau panel': ['#artnouveau'],
  'Autochrome': ['#autochrome'],
  'Faded 1970s photo': ['#vintagephoto'],
  'VHS still': ['#vhs'],
  'Camcorder home video': ['#foundfootage'],
  'Disposable camera': ['#filmphotography'],
  'Photo of a CRT screen': ['#crt'],
  'Trail camera': ['#trailcam'],
};

// Botanical plates of Victorian apothecary specimens (liquorice, nightshade, valerian,
// chamomile and the rest of the generator's apothecary group) get one of these about
// half the time, in place of their usual tag (Dec 18, her picks).
export const APOTHECARY_TAGS = ['#apothecary', '#herbalism'];

// Christmas images get this in place of the extra tag.
export const XMAS_TAG = '#VictorianChristmas';

// Light academia test (Dec 17): outdoor Level 1 scenes get #lightacademia about
// half the time, in place of their usual second tag. Outdoor = the prompt names an
// outdoor place and no indoor one (same word lists as the generator).
export const LIGHT_TAG = '#lightacademia';
const IN_RE = /\b(room|parlou?r|library|hall|hallway|kitchen|attic|bedroom|house|study|corridor|staircase|interior|indoors|window seat|conservatory|glasshouse|greenhouse|chapel|cottage interior)\b/i;
const OUT_RE = /\b(outdoor|garden|meadow|field|woods?|woodland|forest|pond|lake|river|stream|hill|hillside|lane|village|outdoors|orchard|moor|bridge|shore|clearing|grove|ruin|churchyard|graveyard|cemetery|waterfall|lawn|cloister|amphitheater|yew walk|fountain|reeds)\b/i;
export const isOutdoor = prompt => OUT_RE.test(prompt || '') && !IN_RE.test(prompt || '');

export const LEVEL_NAMES = { 1: 'Pretty', 2: 'Previous Occupant', 3: "Someone's Here" };

const ABOUT = `You write for an art account called Drowned Arcadia: soft, faded, low-contrast Victorian and Pre-Raphaelite scenes in moss, sage, cream and taupe. Every image has a level:
- Level 1, Pretty: romantic, dreamy, gently aged.
- Level 2, Previous Occupant: no people; someone's belongings left behind long ago.
- Level 3, Someone's Here: beautiful from far away, wrong up close.

You get the image prompt, its level, usually the image itself, and the captions already used in this batch. Reply with JSON only, no code fence:
{"caption": "...", "alt": "..."}`;

const ALT = `alt: alt text for someone who can't see the image. One to three plain sentences, at most 350 characters, describing what is actually visible in the image (if the image is attached, describe the image, not the prompt, where they differ). Name the medium simply if it's obvious (oil painting, old photograph, storybook illustration, video still). No style jargon.`;

const NEVER = `No emoji, no hashtags, no quotation marks, no end punctuation. Don't mention colors, the palette, the camera, film, the medium or that it's generated. Never use the words creepy, eerie, horror, haunted, spooky, ghost, AI or prompt.`;

export const CAPTION_STYLES = {
  // Short titles, like a painting's label on a gallery wall. The default.
  title: `${ABOUT}

caption: a short title of 2 to 6 words, the way a painting is titled on a gallery wall or a photograph is labeled in an archive. A noun phrase or fragment, never a full sentence. Nobody is speaking: no I, we, my, you, she meant, he promised. Name one concrete thing or moment that's in the picture, plainly. Capitalize only the first word and proper names. ${NEVER} At Level 2 the title can point at what was left behind. At Level 3 it stays calm and ordinary and never names what's wrong. It must not repeat or closely echo any caption under "Already used": vary the wording and the shape (not every title starts with "The").

${ALT}`,

  // A line pencilled on the back of the picture. Warmer, but repeats itself more.
  note: `${ABOUT}

caption: one short line, at most 90 characters, written as if someone had pencilled it on the back of this picture or in a diary. Add one small human thing that isn't in the frame. ${NEVER} At Level 3 the note is calm and ordinary, and never names what's wrong in the picture. It must not repeat or closely echo any caption under "Already used": vary the opening words, the subject and the sentence shape. Avoid the formulas "I kept", "I saved", "I promised" and "she meant to".

${ALT}`,

  // No caption at all: just hashtags (and alt text).
  none: `${ABOUT}

caption: always an empty string "".

${ALT}`,
};
