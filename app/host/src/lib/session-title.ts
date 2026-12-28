import {tr} from './i18n';
import type {Session} from './types';
import {keptTitle} from './cereb-collections';
/** Untitled, empty chats are interface copy; chosen names and prompt titles are user content. */
export function sessionTitle(session:Pick<Session,'title'|'messages'|'defaultTitle'>&{id?:string}){
 return session.title==='New conversation'&&!session.messages.length&&session.defaultTitle!==false?tr('New conversation'):keptTitle(session.id,session.title);
}

/** Cereb patch 0117: the title of a copied chat, in the language of the page and said once, however many copies of copies. */
export function copyTitle(title: string): string {
  const bare = title.replace(/(?: \((?:branch|copy)\))+$/, '');
  const marked = tr('{0} (copy)', ['']);
  return tr('{0} (copy)', [marked && bare.endsWith(marked) ? bare.slice(0, -marked.length) : bare]);
}
