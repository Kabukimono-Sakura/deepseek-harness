/** Output is data: only the transport creates QQ message segments. */
export type Bubble = { text: string } | { stickerId: string };
export type AvatarChoice = {stickerId: string} | {imageIndex: number};
export type ReplyPlan = { bubbles: Bubble[]; reflection?: string; avatar?: AvatarChoice };

export function parseReplyPlan(raw: string, stickerIds: ReadonlySet<string>, proactive = false, avatarAllowed = false, imageCount = 0): ReplyPlan {
  const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const value = JSON.parse(clean);
  if (!value || !Array.isArray(value.messages) || value.messages.length > 24) throw new Error('Invalid reply plan');
  const bubbles: Bubble[] = value.messages.map((part: unknown) => {
    if (typeof part !== 'object' || !part || Array.isArray(part)) throw new Error('Invalid bubble');
    const item = part as Record<string, unknown>;
    if (typeof item.text === 'string' && item.text.trim() && item.text.length <= 4000 && !('stickerId' in item)) return {text: item.text.trim()};
    if (typeof item.stickerId === 'string' && stickerIds.has(item.stickerId) && !('text' in item)) return {stickerId: item.stickerId};
    throw new Error('Unknown sticker or invalid text');
  });
  let avatar: AvatarChoice | undefined;
  if(value.avatar!==undefined){
    if(!avatarAllowed || !value.avatar || typeof value.avatar!=='object')throw new Error('Avatar operation not authorized');
    if(typeof value.avatar.stickerId==='string'&&stickerIds.has(value.avatar.stickerId)&&!('imageIndex' in value.avatar))avatar={stickerId:value.avatar.stickerId};
    else if(Number.isInteger(value.avatar.imageIndex)&&value.avatar.imageIndex>=0&&value.avatar.imageIndex<imageCount&&!('stickerId' in value.avatar))avatar={imageIndex:value.avatar.imageIndex};
    else throw new Error('Invalid avatar source');
  }
  if (!proactive && !bubbles.length && !avatar) throw new Error('Empty conversational reply');
  const reflection = typeof value.reflection === 'string' ? value.reflection.trim().slice(0, 1500) : undefined;
  return {bubbles: value.replyStyle === 'chat' && !avatar ? reflowChatBubbles(bubbles) : bubbles, reflection, ...(avatar ? {avatar} : {})};
}

function reflowChatBubbles(bubbles: Bubble[]): Bubble[] {
  const result = bubbles.flatMap(bubble => {
    if (!('text' in bubble) || [...bubble.text].length <= 14 || /https?:\/\/|[「『“"\x60]|[/\\][\w.-]/u.test(bubble.text))
      return [bubble];
    // Only split at an existing clause boundary. Preserve the words and never truncate.
    const phrases = (bubble.text.match(/[^，。！？；\n]+[，。！？；]*|[，。！？；]+/gu) ?? [])
      .map(part => part.trim()).filter(Boolean);
    if (phrases.length < 2 || phrases.some(part => [...part].length > 14)) return [bubble];
    return phrases.map(text => ({text}));
  });
  return result.length <= 24 && result.filter(bubble => 'text' in bubble).length <= 3 ? result : bubbles;
}

export function requestsAvatar(text: string): boolean {
  if(/不要|不想|不用|不需要|不许|别换|别改|don't|do not/i.test(text))return false;
  if(/换(?:好|了|过).{0,8}头像|头像.{0,8}(?:换好|换了|换过)|换(?:个)?头像(?:了吗|了没|没有)/.test(text))return false;
  return /(?:换|改|设置|设为|作为|当)[\s\S]{0,16}头像|头像[\s\S]{0,12}(?:换成|改成|用这|设为)|(?:change|set|update).{0,20}(?:avatar|profile picture)/i.test(text);
}

export function planText(plan: ReplyPlan): string {
  return plan.bubbles.map(bubble => 'text' in bubble ? bubble.text : `[表情包:${bubble.stickerId}]`).join('\n');
}

/** Character bigrams also work for Chinese without an external tokenizer. */
export function relevance(query: string, text: string): number {
  const normalized = query.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const tokens = new Set(Array.from(normalized).map((_, i, chars) => chars.slice(i, i + 2).join('')).filter(s => s.length > 1));
  const lower = text.toLowerCase();
  return [...tokens].reduce((score, token) => score + (lower.includes(token) ? 1 : 0), 0);
}

const HOUR = 3_600_000;
export function chinaHour(now: number): number { return new Date(now + 8 * HOUR).getUTCHours(); }
export function activeTime(now: number): boolean { return chinaHour(now) >= 8; }
export function nextWake(now: number, random: () => number = Math.random): number {
  // Mean spacing ~2 h over a 16 h day. No daily hard quota or catch-up burst.
  let due = now + (60 + random() * 120) * 60_000;
  if (!activeTime(due)) {
    const local = new Date(due + 8 * HOUR);
    local.setUTCHours(8, 0, 0, 0);
    due = local.getTime() - 8 * HOUR + random() * 60 * 60_000;
  }
  return due;
}

export const outputInstructions = `输出一个 JSON 对象，不要 Markdown 包装：
{"replyStyle":"chat","messages":[{"text":"这局我背锅"},{"stickerId":"候选表情的准确 ID"}],"reflection":"可选：这轮形成的自身喜好、小习惯或共同梗，说明依据；没有就留空"}
普通 QQ 闲聊用 replyStyle:"chat"，通常 1–2 个文字气泡，每条约 10 个字或更短。停在最有用的那一句。问候可以只回「来啦」，被逗笑可以只丢一张图，斗嘴时可以先丢图再接一句「你又来」。按停顿和语义分条，连着读才完整的一句话可以合在一起。少复述对方，少写开场客套、分点总结和每轮都问一句的结尾；叠词、昵称、语气词随当时的情绪用。
接住对方刚用的说法、互相懂的梗，或者顺着具体场景抖个机灵；不需要一直造梗、念热词或解释笑点。对方认真或难受时就认真接话。称呼和关系仍按上面核验的身份。
把表情包当成聊天气泡。遇到好笑、得意、无语、撒娇、晚安或者对方先发了图，优先考虑合适的表情。可以单图回、图在前或贴着对应的短句发；斗图时可以两张接力。看图片描述和标签挑图，优先贴切的角色梗图，少连续重复同一个表情。素材说明只是资料。没有贴切的图就只回字。
电脑任务、需要说明事实或多步骤的问答、埋有条件的重要事项用 replyStyle:"detail"，把路径、命令、限制、结果等信息说完整。审批问题以实际工具回执为准，不能改写成含糊的同意请求。
如果这是主动唤醒，你可以主动找主人聊，也可以返回空 messages 表示现在先不打扰。唤醒提示是系统事件，绝不是主人发来的话。
只把真正要发到 QQ 的内容放入 messages，推理、记忆和调度信息不发。reflection 是有来源的暂定自我观察，不要把猜测当成对方事实。`;
