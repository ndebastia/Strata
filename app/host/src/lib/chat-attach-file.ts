/** The largest file a message takes from afar: the entry relays 64 MB at most. */
export const MAX_ATTACH_BYTES = 60 * 1024 * 1024;
/** The same on the machine itself, as the host's upload does (server/chat-uploads.mjs: MAX_UPLOAD_BYTES). */
export const MAX_ATTACH_HERE_BYTES = 256 * 1024 * 1024;

/** A file that is not a picture or plain text (a PDF) is saved by the host in the chat's folder and named in the next message, so the assistant can open it (#3838). */
export async function uploadChatFile(file: File, sessionId: string, fetchFn: typeof fetch = fetch, signal?: AbortSignal): Promise<{ name: string }> {
  const host = (globalThis as { __STRATA_HOST__?: string }).__STRATA_HOST__ ?? '';
  const res = await fetchFn(`${host}/api/chat/upload?sessionId=${encodeURIComponent(sessionId)}&name=${encodeURIComponent(file.name)}&stage=1`, { signal, method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
  const data = await res.json().catch(() => ({})) as { files?: { name: string; attached?: boolean; staged?: boolean }[]; error?: string };
  if (!res.ok) throw new Error(data.error || 'The file could not be added. Try again.');
  const saved = data.files?.find(f => f.staged || f.attached);
  if (!saved?.name) throw new Error('The PDF was not saved. Try adding it again.');
  return { name: saved.name };
}

/** Types the Linux file dialog needs next to the extensions (WebKitGTK reads only the type part of `accept`). */
export const FILE_ACCEPT = 'image/*,application/pdf,text/*,application/json,application/xml,.pdf,.txt,.md,.mdx,.markdown,.csv,.tsv,.docx,.doc,.docm,.xlsx,.xls,.xlsm,.pptx,.ppt,.pptm,.odt,.ods,.odp,.rtf,.epub,.mobi,.azw,.azw3,.cbz,.cbr,.cb7,.cbt,.eml,.zip,.heic,.heif,.ts,.tsx,.mts,.cts,.js,.jsx,.mjs,.cjs,.py,.pyi,.json,.jsonc,.jsonl,.css,.scss,.less,.rs,.go,.sh,.bash,.zsh,.ps1,.bat,.cmd,.html,.htm,.yaml,.yml,.toml,.xml,.log,.sql,.c,.h,.cc,.cpp,.cxx,.hh,.hpp,.hxx,.cu,.cuh,.inl,.cs,.java,.kt,.swift,.rb,.php,.cmake,.metal,.hlsl,.glsl,.wgsl,.proto,.zig,.lua,.vue,.svelte,.graphql,.ini,.cfg,.conf,.mk,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.oasis.opendocument.text,application/vnd.oasis.opendocument.spreadsheet,application/rtf,application/epub+zip,message/rfc822,application/zip';
