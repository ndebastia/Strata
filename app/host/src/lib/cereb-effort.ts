/**
 * Cereb patch 0058: the reasoning effort Cereb chooses. On the connection of a Cereb gateway
 * (:8012, or a relative's between :8820 and :8859) the menu
 * offers Auto first, a chat that picked no level the model takes runs on Auto, and from afar the effort
 * is always Auto (the menu is hidden there). Auto goes out as `reasoning_effort: "auto"`; the gateway
 * serves it at the model's default level and its adaptive control decides each turn.
 */
export const CEREB_AUTO = 'Auto';

/** Whether a connection's address is Cereb's gateway, the one place that understands Auto. */
export function onCerebGateway(baseUrl: string | null | undefined): boolean {
    return /:(?:8012|88[2-5]\d)(\/|$)/.test(String(baseUrl ?? ''));
}

/**
 * The level a turn asks for. Off the gateway Auto means nothing, so it gives way to the model's own
 * default (undefined). On the gateway Medium is Auto: it was every chat's untouched default and the
 * Qwen4 menu never offered it, so no person picked it there.
 */
export function cerebEffort(chosen: string | null | undefined, onCereb: boolean, remote: boolean): string | undefined {
    if (remote) return CEREB_AUTO;
    if (!onCereb) return chosen && chosen !== CEREB_AUTO ? chosen : undefined;
    return chosen && chosen !== 'Medium' ? chosen : CEREB_AUTO;
}
