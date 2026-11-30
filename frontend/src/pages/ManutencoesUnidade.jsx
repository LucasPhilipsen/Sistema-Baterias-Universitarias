import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { profiles } from '../auth/access.js';
import { Button, Loading, Message } from '../components/ui.jsx';
import { readInstrumento, situacoes } from './instrumentos.js';
import { displayManutencaoDate, manutencaoError, readManutencao, readManutencoes, validateMotivo } from './manutencoes.js';
import styles from './ManutencoesUnidade.module.css';

export default function ManutencoesUnidade({ unidade, revision, disabled, onBusyChange, onRefresh, onClose }) {
  const { usuario, session } = useAuth();
  const allowed = usuario?.perfil === profiles.DIRETORIA;
  const identity = `${usuario?.id}:${usuario?.perfil}`;
  const id = useId();
  const [query, setQuery] = useState({ loading: true, data: null, error: '' });
  const [motivo, setMotivo] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(null);
  const operation = useRef(null);
  const heading = useRef(null);
  const field = useRef(null);
  const noticeBox = useRef(null);
  const confirmation = useRef(null);
  const closeTrigger = useRef(null);
  const current = query.identity === identity && query.instrumentoId === unidade.id && query.revision === revision;
  const loading = !current || query.loading;
  const data = current && !loading && !query.error ? query.data : null;
  const active = data?.manutencoes.find(item => item.situacao === 'ABERTA');
  const canOpen = data?.unidade.situacao === 'DISPONIVEL' && !active;
  const canClose = active && data.unidade.situacao === 'EM_MANUTENCAO';
  const readonly = disabled || busy || loading || Boolean(query.error);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => () => {
    if (operation.current) { operation.current.abort(); operation.current = null; onBusyChange(false); }
  }, [identity, unidade.id, onBusyChange]);
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const scope = { identity, instrumentoId: unidade.id, revision };
    setQuery({ ...scope, loading: true, data: null, error: '' });
    setClosing(null);
    (async () => {
      try {
        const options = { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) };
        const [unitResponse, historyResponse] = await Promise.all([
          session.request(`/instrumentos/${unidade.id}`, options),
          session.request(`/instrumentos/${unidade.id}/manutencoes`, options),
        ]);
        const updatedUnit = readInstrumento(unitResponse?.instrumento);
        if (updatedUnit.id !== unidade.id) throw new Error('Unidade inválida.');
        const manutencoes = readManutencoes(historyResponse, unidade.id);
        if (!controller.signal.aborted) setQuery({ ...scope, loading: false, data: { unidade: updatedUnit, manutencoes }, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setQuery({ ...scope, loading: false, data: null, error: manutencaoError(error) });
      }
    })();
    return () => controller.abort();
  }, [session, allowed, identity, unidade.id, revision]);
  useEffect(() => { if (closing) confirmation.current?.focus(); }, [closing]);

  async function save(original = null) {
    if (!allowed || readonly || operation.current || (original ? !canClose || active.id !== original.id : !canOpen)) return;
    const validation = original ? { body: {}, error: '' } : validateMotivo(motivo);
    setFieldError(validation.error); setNotice(null);
    if (validation.error) { field.current?.focus(); return; }
    const controller = new AbortController();
    operation.current = controller; setBusy(true); onBusyChange(true);
    try {
      const response = await session.request(`/instrumentos/${unidade.id}/manutencoes${original ? `/${original.id}/encerramento` : ''}`, {
        method: original ? 'PUT' : 'POST', body: validation.body,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      const saved = readManutencao(response?.manutencao, unidade.id);
      if (original ? saved.id !== original.id || saved.situacao !== 'ENCERRADA' || saved.motivo !== original.motivo
        || Date.parse(saved.abertaEm) !== Date.parse(original.abertaEm)
        : saved.situacao !== 'ABERTA' || saved.motivo !== validation.body.motivo) throw new Error('Confirmação inválida.');
      if (controller.signal.aborted) return;
      setNotice({ text: original ? 'Manutenção encerrada com sucesso.' : 'Manutenção aberta com sucesso.' });
      setMotivo(''); setClosing(null);
    } catch (error) {
      if (!controller.signal.aborted) setNotice({ text: manutencaoError(error, true), error: true });
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false); onBusyChange(false); onRefresh();
        requestAnimationFrame(() => noticeBox.current?.focus());
      }
      if (operation.current === controller) operation.current = null;
    }
  }

  if (!allowed) return null;
  return <section className={styles.panel} aria-labelledby={`${id}-title`} aria-busy={loading || busy}>
    <div className={styles.heading}>
      <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>Manutenções de {data?.unidade.identificacao ?? unidade.identificacao}</h3>
      <div className={styles.actions}>
        <Button variant="secondary" disabled={disabled || busy || loading} onClick={() => { setNotice(null); onRefresh(); }}>Atualizar manutenções</Button>
        <Button variant="secondary" disabled={disabled || busy} onClick={onClose}>Fechar manutenções</Button>
      </div>
    </div>
    {notice && <div ref={noticeBox} tabIndex={-1}><Message variant={notice.error ? 'error' : 'info'}>{notice.text}</Message></div>}
    {loading ? <Loading>Carregando unidade e histórico de manutenção…</Loading> : query.error ? <Message variant="error">{query.error}</Message> : data && <>
      <p>Situação atual da unidade: <strong>{situacoes[data.unidade.situacao]}</strong>.</p>
      {data.unidade.situacao === 'EMPRESTADO' && <Message>Unidade emprestada. Registre a devolução antes de abrir uma manutenção.</Message>}
      {(!canOpen && !canClose && data.unidade.situacao !== 'EMPRESTADO') && <Message>Não há operação de manutenção disponível para a situação consultada. Atualize as consultas para conferir o histórico e o estoque.</Message>}
      {canOpen && <form className={styles.form} noValidate aria-busy={busy} onSubmit={event => { event.preventDefault(); void save(); }}>
        <h4>Nova manutenção</h4>
        <div className={styles.field}>
          <label htmlFor={`${id}-motivo`}>Motivo (obrigatório)</label>
          <textarea id={`${id}-motivo`} ref={field} rows={4} required value={motivo} disabled={readonly} aria-invalid={fieldError ? true : undefined} aria-describedby={`${id}-hint`}
            onChange={event => { setMotivo(event.target.value); setFieldError(''); setNotice(null); }} />
          <small id={`${id}-hint`} className={fieldError ? styles.error : undefined}>{fieldError || 'De 1 a 500 caracteres. A unidade ficará indisponível até o encerramento.'}</small>
        </div>
        <div className={styles.actions}><Button type="submit" disabled={readonly}>{busy ? 'Abrindo manutenção…' : 'Abrir manutenção'}</Button></div>
      </form>}
      {closing && canClose && closing === active.id && <section className={styles.confirmation} ref={confirmation} tabIndex={-1} aria-labelledby={`${id}-confirm-title`}>
        <h4 id={`${id}-confirm-title`}>Confirmar encerramento</h4>
        <p>Encerrar a manutenção de <strong>{data.unidade.identificacao}</strong>? A unidade voltará a ficar disponível.</p>
        <p className={styles.reason}>{active.motivo}</p>
        <div className={styles.actions}>
          <Button disabled={readonly} onClick={() => void save(active)}>{busy ? 'Encerrando manutenção…' : 'Confirmar encerramento'}</Button>
          <Button variant="secondary" disabled={readonly} onClick={() => { setClosing(null); requestAnimationFrame(() => closeTrigger.current?.focus()); }}>Manter manutenção aberta</Button>
        </div>
      </section>}
      <section className={styles.history} aria-labelledby={`${id}-history-title`}>
        <h4 id={`${id}-history-title`}>Histórico de manutenção</h4>
        {!data.manutencoes.length ? <Message>Nenhuma manutenção registrada para esta unidade.</Message> : <ul className={styles.list}>{data.manutencoes.map(item => <li key={item.id} className={styles.record}>
          <div className={styles.heading}><p className={styles.reason}>{item.motivo}</p><span className={styles.badge}>{item.situacao === 'ABERTA' ? 'Aberta' : 'Encerrada'}</span></div>
          <dl className={styles.details}>
            <div><dt>Abertura</dt><dd><time dateTime={item.abertaEm}>{displayManutencaoDate(item.abertaEm)}</time></dd></div>
            <div><dt>Encerramento</dt><dd>{item.encerradaEm ? <time dateTime={item.encerradaEm}>{displayManutencaoDate(item.encerradaEm)}</time> : 'Ainda em manutenção'}</dd></div>
          </dl>
          {canClose && item.id === active.id && <div className={styles.actions}><Button ref={closeTrigger} variant="secondary" disabled={readonly || closing !== null} onClick={() => { setClosing(item.id); setNotice(null); }}>Encerrar manutenção</Button></div>}
        </li>)}</ul>}
      </section>
    </>}
  </section>;
}
