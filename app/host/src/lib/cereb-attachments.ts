/**
 * How an attached text file enters the message (Cereb patch 0071). Under `File: name` the model went and read
 * a file that is on no disk, 8 turns in 18; told the file is open and whole, it answers from it (18 in 18).
 */
export const attachedText = (name: string, text: string): string =>
    `Attached file: ${name} (already open: its full text follows, answer from it)\n\n${text}`;

const LABEL = /^Attached file: (.+) \(already open: its full text follows, answer from it\)$/gm;

/** A sent message as its bubble shows it: the label keeps the file's name and loses the words meant for the model. */
export const shownAttached = (content: string, label: (name: string) => string): string =>
    content.replace(LABEL, (_whole, name: string) => label(name));
