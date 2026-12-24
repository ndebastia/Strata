import {tr} from './i18n';
import type {Session} from './types';
import {keptTitle} from './cereb-collections';
/** Untitled, empty chats are interface copy; chosen names and prompt titles are user content. */
export function sessionTitle(session:Pick<Session,'title'|'messages'|'defaultTitle'>&{id?:string}){
 return session.title==='New conversation'&&!session.messages.length&&session.defaultTitle!==false?tr('New conversation'):keptTitle(session.id,session.title);
}
