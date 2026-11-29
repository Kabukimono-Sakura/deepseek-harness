export function approvalIntent(text){
  const words=text.normalize('NFKC').trim().toLowerCase().replace(/[。.!！~～]+$/u,'').trim();
  if(/^(?:看(?:一下|看)?(?:具体)?(?:命令|操作|详情)|发(?:一下)?(?:命令|操作)(?:给我看)?|怎么改|什么命令)[?？]?$/u.test(words))return 'details';
  const clauses=words.split(/\s*[,，、。；;]+\s*/u);
  const deny=/^(?:不用了?|先不(?:用|做|改|执行)了?|不(?:同意|可以|授权|确认)|别(?:改|做|执行)了?|取消(?:吧|这次操作)?|拒绝|算了(?:吧)?|no|nope)$/u;
  const declines=clause=>deny.test(clause.replace(/^(?:但(?:是)?|不过)\s*/u,''))||/^(?:等等|等一下|先等等)$/u.test(clause);
  const allow=/^(?:ok(?:ay)?|yes|好(?:的|呀|啊|啦|吧)?|可以(?:的|呀|啊|啦)?|(?:同意|确认|授权|允许)(?:了[呀啊啦]?|这次(?:操作|修改)?)?|继续吧?|执行吧?|去做吧|改吧|写吧|创建吧|(?:我)?不是(?:已经|刚才|刚刚)?(?:说了)?(?:ok(?:ay)?|确认|授权|同意)了?吗[?？]?)$/u;
  const acknowledgment=clause=>/^嗯+$/u.test(clause);
  if(!clauses.every(clause=>allow.test(clause)||declines(clause)||acknowledgment(clause)))return null;
  if(clauses.some(declines))return 'deny';
  if(clauses.some(clause=>allow.test(clause)))return 'allow';
  return null;
}

export function resemblesApprovalReply(text){
  const words=text.normalize('NFKC').trim();
  return words.length<=48&&(/^(?:嗯+|ok+k*|okay|yep|行(?:的|吧|啊)?)(?:[。.!！~～]*$|\s*[,，、])/iu.test(words)
    || /^(?:我|刚才|刚刚|已经|都|你|怎么|为什么|不是)?[^\r\n]{0,12}(?:确认|授权|同意|批准)(?:了|过|了吗|了吗[?？]|还没|没生效|了吗[呀啊])?[\s。.!！~～?？]*$/u.test(words));
}

export function approvalDetails(approval){
  return `我要用 ${approval.toolName} 执行以下操作。\n${approval.details}\n\n${approval.question}`;
}
