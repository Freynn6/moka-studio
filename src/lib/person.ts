// 人物外貌一律跟随用户上传的照片：
// 模板只决定服装、场景、光线、动作、构图；性别、发型、发色、长度、胡须、妆容都不写死。
// 所有提示词（自有模板、Promicat 配方、换姿势、风格写真）出口处都过一遍 personFromPhoto()。

export const HAIR_FROM_PHOTO =
  'Hair: exactly as in image 1 — same hairstyle, length, colour, texture and parting; do not restyle, cut, lengthen, curl, straighten, tie up or add bangs (wind or rain may only move it).'
export const MAKEUP_FROM_PHOTO =
  'Makeup and facial hair: exactly as in image 1 — keep their own makeup or bare face and any facial hair as they are; do not add, remove or change makeup, lip colour, beard or stubble.'

const GENDER_WORDS: [RegExp, string][] = [
  [/\b(real|natural) (male|female|men's|women's) skin\b/gi, '$1 skin'],
  [/\b(men's|women's|mens|womens|masculine|feminine) /gi, ''],
  [/\b(male|female) /gi, ''],
  [/\bhimself\b|\bherself\b/gi, 'themselves'],
  [/\bhis\b|\bher\b/gi, 'their'],
  [/\bhe\b|\bshe\b/gi, 'they'],
]

/** 把提示词里写死的外貌（性别、发型、妆容、胡须）换成「按照片」 */
export function personFromPhoto(prompt: string) {
  let s = prompt
  // 「Hair: ……」「Makeup: ……」整句替换（到句号为止）
  s = s.replace(/\bHair:[^.\n]*\./g, '\u0000HAIR\u0000')
  s = s.replace(/\bMakeup:[^.\n]*\./g, '\u0000MAKEUP\u0000')
  // 服装句（wearing …）里夹带的发型、妆容、发饰分句去掉，衣服本身保留
  s = s.replace(/\b([Ww]earing )([^.\n]*)\./g, (_, w: string, body: string) =>
    w + body.split(/,\s*/).filter((c) => !/\b(hair|hairstyle|lipstick|lip colou?r|lips|makeup|make-up|eyeliner|mascara|blush|hair ?clips?|butterfly clips|hairpins?|hairband|headband)\b/i.test(c)).join(', ') + '.')
  // 皮肤描述里的胡茬、胡须等短语
  s = s.replace(/,?\s*[^,.;:\n]*\b(stubble|beard|moustache|mustache|clean-shaven|five o'clock shadow)\b[^,.;\n]*/gi, '')
  s = s.replace(/\breal human skin under the makeup\b/gi, 'real human skin')
  for (const [re, to] of GENDER_WORDS) s = s.replace(re, to)
  // 每种只保留一次，并确保一定存在
  const once = (t: string, mark: string, line: string) => {
    let seen = false
    t = t.replace(new RegExp(`\u0000${mark}\u0000`, 'g'), () => (seen ? '' : ((seen = true), line)))
    return seen ? t : t
  }
  s = once(s, 'HAIR', HAIR_FROM_PHOTO)
  s = once(s, 'MAKEUP', MAKEUP_FROM_PHOTO)
  if (!s.includes(HAIR_FROM_PHOTO)) s = s.replace(/(Subject:[^\n]*?\.|\[1 Subject\][^\n]*)/, `$1 ${HAIR_FROM_PHOTO}`)
  if (!s.includes(MAKEUP_FROM_PHOTO)) s = s.replace(HAIR_FROM_PHOTO, `${HAIR_FROM_PHOTO} ${MAKEUP_FROM_PHOTO}`)
  return s.replace(/[ \t]{2,}/g, ' ').replace(/ \./g, '.').replace(/,\s*\./g, '.')
}
