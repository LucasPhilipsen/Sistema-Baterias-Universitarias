import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { profiles } from '../auth/access.js';
import { Button, FormField, Loading, Message } from '../components/ui.jsx';
import { displayPresencaDate, presencaError, presencaLabel, readPresenca, readPresencas, validatePresenca } from './presencas.js';
import styles from './PresencasEnsaio.module.css';

export default function PresencasEnsaio({ ensaio, disabled, onBusyChange, onClose, onCancelled }) {
  const { usuario, session } = useAuth();
  const allowed = usuario?.perfil === profiles.DIRETORIA;
  const identity = `${usuario?.id}:${usuario?.perfil}`;
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState({ loading: true, data: [], error: '' });
  const [choices, setChoices] = useState({});
  const [errors, setErrors] = useState({});
  const [filter, setFilter] = useState('');
  const [savingId, setSavingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [uncertain, setUncertain] = useState(false);
  const [locked, setLocked] = useState(false);
  const operation = useRef(null);
  const heading = useRef(null);
  const noticeBox = useRef(null);
  const panelId = `presencas-${ensaio.id}`;
  const current = query.identity === identity && query.ensaioId === ensaio.id
    && query.situacao === ensaio.situacao && query.revision === revision;
  const loading = !current || query.loading;
  const records = current && !query.error ? query.data : [];
  const cancelled = ensaio.situacao === 'CANCELADO' || locked;
  const readonly = disabled || savingId !== null || cancelled || uncertain || loading || Boolean(query.error);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => () => {
    if (operation.current) { operation.current.abort(); operation.current = null; onBusyChange(ensaio.id, false); }
  }, [ensaio.id, identity, onBusyChange]);
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const scope = { identity, ensaioId: ensaio.id, situacao: ensaio.situacao, revision };
    setQuery({ ...scope, loading: true, data: [], error: '' });
    (async () => {
      try {
        const result = await session.request(`/ensaios/${ensaio.id}/presencas`, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        const data = readPresencas(result);
        if (controller.signal.aborted) return;
        setQuery({ ...scope, loading: false, data, error: '' });
        setChoices(Object.fromEntries(data.map(item => [item.integranteId, item.presente === null ? '' : String(item.presente)])));
        setErrors({}); setUncertain(false);
      } catch (error) {
        if (!controller.signal.aborted) setQuery({ ...scope, loading: false, data: [], error: presencaError(error) });
      }
    })();
    return () => controller.abort();
  }, [allowed, identity, ensaio.id, ensaio.situacao, session, revision]);

  async function save(event, integranteId) {
    event.preventDefault();
    if (!allowed || readonly || operation.current || !records.some(item => item.integranteId === integranteId)) return;
    const form = event.currentTarget;
    const validation = validatePresenca(choices[integranteId]);
    setNotice(null); setErrors(previous => ({ ...previous, [integranteId]: validation.error }));
    if (validation.error) { requestAnimationFrame(() => form.querySelector('select')?.focus()); return; }
    const trigger = form.querySelector('button[type="submit"]');
    const controller = new AbortController();
    operation.current = controller;
    setSavingId(integranteId); onBusyChange(ensaio.id, true);
    try {
      const result = await session.request(`/ensaios/${ensaio.id}/presencas/${integranteId}`, {
        method: 'PUT', body: validation.body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      const saved = readPresenca(result?.presenca, true);
      if (saved.integranteId !== integranteId || saved.presente !== validation.body.presente) throw new Error('Confirmação inválida.');
      if (controller.signal.aborted) return;
      setQuery(previous => ({ ...previous, data: previous.data.map(item => item.integranteId === integranteId ? saved : item) }));
      setChoices(previous => ({ ...previous, [integranteId]: String(saved.presente) }));
      setNotice({ text: `Marcação de ${saved.nome} salva: ${presencaLabel(saved.presente)}.` });
      requestAnimationFrame(() => trigger?.focus());
    } catch (error) {
      if (controller.signal.aborted) return;
      setNotice({ text: presencaError(error, true), error: true });
      setUncertain(true);
      if (error.data?.error?.code === 'ENSAIO_CANCELADO') { setLocked(true); onCancelled(ensaio.id); }
      requestAnimationFrame(() => noticeBox.current?.focus());
    } finally {
      if (!controller.signal.aborted) { setSavingId(null); onBusyChange(ensaio.id, false); }
      if (operation.current === controller) operation.current = null;
    }
  }

  if (!allowed) return null;
  const term = filter.trim().toLocaleLowerCase('pt-BR');
  const visible = records.filter(item => item.nome.toLocaleLowerCase('pt-BR').includes(term));
  return <section id={panelId} className={styles.panel} aria-labelledby={`${panelId}-title`} aria-busy={loading || savingId !== null}>
    <div className={styles.heading}>
      <h4 id={`${panelId}-title`} ref={heading} tabIndex={-1}>Lista de presença</h4>
      <div className={styles.toolbar}>
        <Button variant="secondary" disabled={disabled || savingId !== null || loading} onClick={() => { setNotice(null); setRevision(value => value + 1); }}>Atualizar lista de presença</Button>
        <Button variant="secondary" disabled={disabled || savingId !== null} onClick={onClose}>Fechar lista de presença</Button>
      </div>
    </div>
    <p className={styles.hint}>Registre o comparecimento de cada integrante, mesmo de quem não confirmou participação. Os registros de presença e de participação prevista são independentes.</p>
    {cancelled && <Message>Ensaio cancelado. Consulte o histórico; novas marcações estão indisponíveis.</Message>}
    {notice && <div ref={noticeBox} tabIndex={-1}><Message variant={notice.error ? 'error' : 'info'}>{notice.text}</Message></div>}
    {uncertain && !cancelled && <Message>Atualize a lista de presença para conferir os registros antes de fazer outra alteração.</Message>}
    {loading ? <Loading>Carregando lista de presença…</Loading> : query.error ? <Message variant="error">{query.error}</Message>
      : records.length === 0 ? <Message>Nenhum integrante cadastrado para registrar presença.</Message> : <>
        <div className={styles.search}><FormField label="Buscar integrante na lista de presença" type="search" value={filter} disabled={disabled || savingId !== null} onChange={event => setFilter(event.target.value)} /></div>
        <p className={styles.hint}>Datas das marcações em America/Sao_Paulo.</p>
        {visible.length === 0 ? <Message>Nenhum integrante encontrado nesta busca.</Message> : <ul className={styles.members}>{visible.map(item => {
          const rowId = `${panelId}-${item.integranteId}`;
          return <li key={item.integranteId} className={styles.member} aria-labelledby={`${rowId}-name`}>
            <div className={styles.heading}><h5 id={`${rowId}-name`}>{item.nome}</h5><span role="status" className={`${styles.badge} ${item.presente === true ? styles.present : ''}`}>{presencaLabel(item.presente)}</span></div>
            <p className={styles.timestamp}>{item.registradoEm ? <>Última marcação: <time dateTime={item.registradoEm}>{displayPresencaDate(item.registradoEm)}</time></> : 'Nenhuma marcação registrada.'}</p>
            {!cancelled && <form className={styles.form} noValidate onSubmit={event => void save(event, item.integranteId)} aria-busy={savingId === item.integranteId}>
              <div className={styles.field}>
                <label htmlFor={`${rowId}-choice`}>Comparecimento de {item.nome}</label>
                <select id={`${rowId}-choice`} required value={choices[item.integranteId] ?? ''} disabled={readonly}
                  aria-invalid={errors[item.integranteId] ? true : undefined} aria-describedby={errors[item.integranteId] ? `${rowId}-error` : undefined}
                  onChange={event => { setChoices(previous => ({ ...previous, [item.integranteId]: event.target.value })); setErrors(previous => ({ ...previous, [item.integranteId]: '' })); setNotice(null); }}>
                  <option value="">Selecione uma marcação</option><option value="true">Presente</option><option value="false">Ausente</option>
                </select>
                {errors[item.integranteId] && <span id={`${rowId}-error`} className={styles.error}>{errors[item.integranteId]}</span>}
              </div>
              <Button type="submit" disabled={readonly} aria-label={`Salvar presença de ${item.nome}`}>{savingId === item.integranteId ? 'Salvando presença…' : 'Salvar presença'}</Button>
            </form>}
          </li>;
        })}</ul>}
      </>}
  </section>;
}
