import { useEffect, useSyncExternalStore } from 'react';
import {
    addShare, dismissShareProblem, ignoreShare, lookForShare, type ShareComposer, shareState, shareSummary,
    watchShare,
} from '../lib/cereb-share';
import { tr } from '../lib/i18n';
import { Btn } from './ui';

/** What another app shared (patch 0070): offered above the input, added or erased on a tap only. */
export function CerebShare({ ready, composer }: { ready: boolean; composer: ShareComposer }) {
    const { offer, waiting, refused, unreadable } = useSyncExternalStore(watchShare, shareState);
    useEffect(() => { void lookForShare(); }, []);
    const problem = unreadable ? tr("The share could not be read.")
        : refused ? tr("Too big or too many, not added: {0}", [refused]) : '';
    const summary = offer ? shareSummary(offer) : null;
    const what = summary
        ? [summary.words, summary.count ? tr("{0} file(s)", [summary.count]) : ''].filter(Boolean).join(', ') : '';
    return <>
        {problem ? <div className="row row--between">
            <p className="xs inline-error" role="alert" style={{ overflowWrap: 'anywhere' }}>{problem}</p>
            <Btn variant="ghost" size="sm" onClick={dismissShareProblem}>{tr("Dismiss")}</Btn>
        </div> : null}
        {summary ? <div className="parked" role="status">
            <div className="parked__item">
                <span className="parked__text">{tr("Received from a share: {0}", [what])}</span>
                <Btn variant="primary" onClick={() => void addShare(composer, ready)}>{tr("Add")}</Btn>
                <Btn onClick={() => void ignoreShare()}>{tr("Ignore")}</Btn>
            </div>
            {waiting ? <p className="xs muted">
                {tr("The files will be added when Cereb can take them: press Add then.")}
            </p> : null}
        </div> : null}
    </>;
}
