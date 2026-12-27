import { go, setSettingsSection } from '../lib/store';

/**
 * Settings -> Cereb (patch 0004; map only since patch 0067): every administration panel now
 * lives in the view that serves it. This page reads nothing, posts nothing and mounts no
 * closed row: it only says where each subject is settled, so the operator finds it in one
 * click and never sees the whole administration piled in one settings screen.
 */

/** Open Settings > Cereb (the map). */
export function openCerebSettings(): void {
    setSettingsSection('Cereb');
    go('settings');
}

interface Destination {
    label: string;
    detail: string;
    href?: string;
    section?: 'Tools';
}

const DESTINATIONS: Destination[] = [
    { label: 'Service', detail: 'démarrer, mettre en veille, redémarrer ou tout arrêter ; l’ouverture de session et les journaux', href: '#/cereb' },
    { label: 'Moteur et nœuds', detail: 'le moteur servi, sa fenêtre, l’entrée de chat et les machines de travail', href: '#/monitor' },
    { label: 'Tours servis', detail: 'mémoire injectée, durée, jetons et avis, tour par tour', href: '#/monitor' },
    { label: 'Travailleur', detail: 'le cycle au repos, le plan en cours et les derniers épisodes', href: '#/tasks?view=schedule' },
    { label: 'Sûreté', detail: 'les refus du moniteur, les mandats et le journal', href: '#/cereb?tab=aujourdhui&focus=safety' },
    { label: 'Porte d’approbation', detail: 'les outils approuvés « Toujours » en mode Manuel', href: '#/cereb?tab=aujourdhui' },
    { label: 'Mécanismes', detail: 'ce que Cereb fait seul, son coût et le verdict du juge', href: '#/cereb?tab=progres' },
    { label: 'Apprentissage détaillé', detail: 'poids d’outils, réglages adaptatifs, espace de travail, monde-modèle', href: '#/cereb?tab=progres' },
    { label: 'Bancs et évaluation', detail: 'la grille, les instruments et les derniers rapports de bancs', href: '#/cereb?tab=progres' },
    { label: 'Catalogue d’outils MCP', detail: 'les serveurs déclarés, leurs outils et leurs appels réels', section: 'Tools' },
    { label: 'Images', detail: 'le modèle d’image et les réglages de l’outil du chat', href: '#/models' },
    { label: 'Accès', detail: 'l’entrée 8080, l’accès distant et les proches inscrits', href: '#/serving' },
];

export function SettingsCereb() {
    return (
        <div className="stack stack--lg settings-cereb">
            <section className="settings-section">
                <h2 className="h3" style={{ marginBottom: 10 }}>Où se règle chaque sujet</h2>
                <p className="small muted" style={{ margin: '0 0 12px' }}>
                    L’administration de Cereb vit dans la vue qui s’en sert : le moteur et les nœuds dans Moniteur,
                    le travailleur dans Tâches · Planning, la sûreté dans Aujourd’hui, l’apprentissage et les bancs
                    dans Progrès, le catalogue MCP dans Réglages &gt; Outils, les images dans Modèles et l’accès dans Serving.
                </p>
                <div className="st-card st-card--flush">
                    {DESTINATIONS.map((row, index) => (
                        <div key={row.label} style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap', padding: '10px 14px', borderTop: index ? '1px solid var(--st-line-soft)' : undefined }}>
                            <span style={{ minWidth: 190, fontWeight: 600, whiteSpace: 'nowrap' }}>{row.label}</span>
                            <span className="small muted" style={{ flex: 1, minWidth: 0 }}>{row.detail}</span>
                            {row.section
                                ? <button type="button" className="text-action" aria-label={`Ouvrir ${row.label} dans Réglages > Outils`} onClick={() => setSettingsSection(row.section ?? 'Tools')}>Ouvrir</button>
                                : <a className="text-action" href={row.href} aria-label={`Ouvrir ${row.label}`}>Ouvrir</a>}
                        </div>
                    ))}
                </div>
            </section>
        </div>
    );
}