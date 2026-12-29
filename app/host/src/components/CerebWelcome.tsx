import { useEffect, useState } from 'react';
import { gatewayUrl, isDaily } from '../lib/cereb-remote';
import { UsageDashboard } from './UsageDashboard';

type Topic = { title: string; prompt: string };
type Welcome = { who?: string; topics?: Topic[] };

const TOUR: readonly (readonly [string, string])[] = [
    ['Demander', 'Écrivez comme à une personne. Cereb cherche, compare et cite ses sources.'],
    ['Joindre', 'Ajoutez une photo, un document, un livre ou une bande dessinée au message : Cereb le lit.'],
    ['Parler', 'Dictez votre message, ou ouvrez un appel et parlez.'],
    ['Juger', 'Le pouce sous une réponse apprend à Cereb ce qui vous convient.'],
    ['Se souvenir', 'Cereb retient ce qui compte pour vous. Écrivez « oublie » suivi du sujet pour l’effacer.'],
];
const OPERATOR_TOUR: readonly (readonly [string, string])[] = [
    ['Décider', 'Tâches et Cereb, dans la barre de gauche : ses buts, ses propositions et sa mémoire. L’administration se fait au poste, sur :8791.'],
];

/**
 * Cereb patch 0060: an empty chat opens on four subjects to click and a short tour, not on usage counts.
 * The gateway picks the subjects: the operator's follow what Cereb studies, a relative's are plain starts.
 */
export function CerebWelcome({ loaded, onPickPrompt }: Readonly<{ loaded: boolean; onPickPrompt: (prompt: string) => void }>) {
    const [welcome, setWelcome] = useState<Welcome | null>(null);
    useEffect(() => {
        let alive = true;
        void fetch(gatewayUrl('/api/welcome'), { cache: 'no-store' })
            .then((answer) => (answer.ok ? answer.json() : null)).catch(() => null)
            .then((view: Welcome | null) => { if (alive) setWelcome(view ?? {}); });
        return () => { alive = false; };
    }, []);
    const operator = welcome?.who === 'operateur';
    const here = operator && !isDaily();
    const steps = operator ? [...TOUR, ...OPERATOR_TOUR] : TOUR;
    return (
        <section className="usage-home" aria-label="Accueil">
            <h2 style={{ marginBottom: 20 }}>Par quoi commence-t-on ?</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, minHeight: 108 }}>
                {(welcome?.topics ?? []).map((topic) => (
                    <button key={topic.title} type="button" className="st-btn" onClick={() => onPickPrompt(topic.prompt)} title={topic.prompt}
                        style={{ minHeight: 48, height: 'auto', padding: '10px 14px', justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal',
                            background: 'transparent', border: '1px solid var(--st-line)', borderRadius: 14, color: 'inherit', fontWeight: 500 }}>
                        {topic.title}
                    </button>
                ))}
            </div>
            <details style={{ marginTop: 18 }}>
                <summary style={{ cursor: 'pointer', padding: '10px 0' }}>Visite en {steps.length} étapes</summary>
                <ol style={{ margin: 0, paddingInlineStart: 22, display: 'grid', gap: 8 }}>
                    {steps.map(([name, text]) => <li key={name}><strong>{name}.</strong> {text}</li>)}
                </ol>
            </details>
            {here ? <details><summary style={{ cursor: 'pointer', padding: '10px 0' }}>Statistiques d’usage</summary><UsageDashboard loaded={loaded}/></details> : null}
        </section>
    );
}
