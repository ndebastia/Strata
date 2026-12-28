import type { ReactNode } from 'react';
import { go, setSettingsSection } from '../lib/store';
import { ApprovalsRow, ImageParams, PeopleRow } from './CerebAdmin';
import { CerebServiceCard } from './CerebService';
import { CerebSwitches } from './CerebSwitches';
import { card } from './CerebKit';

/**
 * Settings -> Cereb (patch 0119): what the operator can set, set here, each with the panel its own view already uses, so
 * there is one component and one truth per subject. What is only read (turns, benches, engine) stays in its view, one link
 * each at the end. This panel is offered at the administration door only (`offersPanel`).
 */

/** Open Settings > Cereb. */
export function openCerebSettings(): void {
    setSettingsSection('Cereb');
    go('settings');
}

const ELSEWHERE: ReadonlyArray<readonly [label: string, href: string]> = [
    ['Moteur, nœuds et tours servis', '#/monitor'],
    ['Travaux prévus', '#/tasks?view=schedule'],
    ['Refus à lever ou classer', '#/cereb?tab=aujourdhui&focus=safety'],
    ['Activité du jour', '#/cereb?tab=aujourdhui'],
    ['Mesures, bancs et verdicts', '#/cereb?tab=progres'],
    ['Modèles', '#/models'],
    ['Entrée 8080 et accès distant', '#/serving'],
];

function Part({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
    return (
        <section className="settings-section">
            <h2 className="h3" style={{ marginBottom: 4 }}>{title}</h2>
            <p className="small muted" style={{ margin: '0 0 10px' }}>{detail}</p>
            {children}
        </section>
    );
}

export function SettingsCereb() {
    return (
        <div className="stack stack--lg settings-cereb">
            <Part title="Marche et arrêt" detail="Démarrer, mettre en veille ou arrêter Cereb, et choisir s’il s’ouvre avec votre session.">
                <CerebServiceCard />
            </Part>
            <Part title="Ce que Cereb fait seul" detail="Chaque travail se coupe et se remet ici ; l’effet est immédiat et rien n’est effacé.">
                <CerebSwitches />
            </Part>
            <Part title="Outils approuvés pour toujours" detail="En mode Manuel, ces outils ne demandent plus. Retirer une approbation fait revenir la question.">
                <div style={card}><ApprovalsRow /></div>
            </Part>
            <Part title="Proches" detail="Ouvrir ou couper l’accès d’un proche ; sa mémoire est toujours gardée.">
                <div style={card}><PeopleRow /></div>
            </Part>
            <Part title="Images" detail="Les réglages de l’outil qui dessine dans la conversation.">
                <div style={card}><ImageParams /></div>
            </Part>
            <Part title="À consulter ailleurs" detail="Ce qui se lit sans se régler reste dans sa vue.">
                <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18, rowGap: 6 }}>
                    {ELSEWHERE.map(([label, href]) => <a key={href} className="text-action" href={href}>{label}</a>)}
                    <button type="button" className="text-action" onClick={() => setSettingsSection('Tools')}>Catalogue d’outils</button>
                </div>
            </Part>
        </div>
    );
}
