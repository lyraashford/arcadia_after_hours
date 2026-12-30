// One of each pose per morning batch (her call, Dec 27), whoever is doing it: a man with a teacup and a woman with a
// teacup are the same picture twice. Each line is a name for the pose and the words that give it away. A pose can count as
// more than one thing (reading asleep in a chair uses up both "reading" and "asleep").
const THEMES = [
  ['guinea pig', /guinea pig/],
  ['teacup', /teacup/], ['lantern', /lantern/], ['reading', /\bbooks?\b|\bnovels?\b|\breading\b/], ['basket', /basket/],
  ['chin on hand', /chin (?:resting )?on (?:one|her|his|their) (?:hand|folded arms)|resting chin|cheek on (?:his|her) fist/],
  ['leaning', /\bleaning (?!in\b|into\b|back against his|out\b)/], ['clock', /\bclock\b/], ['embroidery', /embroider(?:ing|y) (?:at|hoop)|\bhoop\b/],
  ['flowers', /arranging .*flowers|trading flowers|gathering the same plant|bunch of the same plant|posy|pinning a small flower/], ['smelling a flower', /breathe in a flower|stem of the same plant up to/],
  ['jug', /stoneware jug/], ['piano', /\bpiano\b/], ['dough', /kneading/], ['gardening', /trowel/], ['parasol', /parasol/],
  ['walking', /\bwalking\b/], ['dancing', /danc(?:e|ing)/], ['kiss', /\bkiss/], ['embrace', /embrac|\bholds? (?:her|him) (?:close|tight)|holding (?:each other|her tightly)|forehead to forehead|foreheads (?:touching|together)|into his arms|in his arms|lapels|against his chest|under his coat|clinging/],
  ['holding hands', /holding hands|hands linked|folding her hands|clasping her hands|her hand (?:in|to|resting in) his|hand to his (?:lips|heart)|back of her hand|fingers barely touching|by the hand/],
  ['head on shoulder', /(?:head|chin) (?:resting )?on his shoulder/], ['hair touch', /strand of hair behind|brushing her hair back/], ['locket or ring', /locket|\bring back\b/], ['parting', /\bparting\b|goodbye|walk away|before a journey|turned away|turning away|pulling away|tries to leave/],
  ['windy', /windy day|wind whips/], ['wet', /pond water|in the rain/], ['stile', /\bstile\b/], ['tiptoe', /tiptoe|high shelf/], ['asleep', /\basleep\b/],
  ['chess', /chess/], ['picnic', /picnic/], ['chasing', /chasing/], ['whispering', /whispering/], ['shawl', /shawl/], ['on a wall', /on an old stone wall/], ['bench or settee', /\bbench\b|settee|window seat|by the fire/],
  ['violin', /violin/], ['beehive', /\bskep\b|honeycomb/], ['hood', /under the hood|edge of the hood|drawing the cloak/], ['fixing clothes', /cravat|draping his coat/], ['face to face', /face to face|close but not touching/], ['hat in hand', /hat in his hands/], ['veil', /lifting the edge of her veil|her veil (?:curling|pouring|trailing)/], ['pouring water', /pouring water|water (?:run|spilling)|to fill a cream/],
  ['lying down', /\blying on (?:his|her)\b/], ['kneeling', /\bkneeling\b/], ['knees drawn up', /knees? drawn up/], ['reflection', /reflection/], ['spectacles', /polishing/], ['in profile', /seen in profile|in profile over still/], ['from behind', /seen from behind|back to the viewer/],
  // The look on their face counts too, when it changes how they stand.
  ['over the shoulder', /over (?:one|his|her|their) shoulder(?!s)|glancing back|looking back/],
  ['portrait', /posed for a portrait/], ['light in a doorway', /faint, soft, honey-colored light/], ['empty chairs', /every one of them empty/], ['easel painting', /weathered painting of this very same/], ['wooden model', /small wooden model of this very same room/], ['camera on a tripod', /bellows camera on a tripod/], ['portrait on the wall', /old oval portrait in a worn gilt frame|old portraits in worn gilt frames|old framed portraits/], ['bust', /\bbust\b/], ['riders', /\briders\b/], ['slate', /child’s slate/],
];

export function poseKeys(text) {
  if (!text) return [];
  const t = text.toLowerCase().replace(/over his shoulder into the distance/, '');
  return THEMES.filter(([, re]) => re.test(t)).map(([k]) => k);
}
