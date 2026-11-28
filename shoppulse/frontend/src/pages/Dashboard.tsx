import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmt, LABELS } from '../api'
import { useAsync } from '../hooks'
import { Badge, ErrorBox, Spinner, Stat, toneFor, useToast } from '../components/ui'
import type { BulkState } from '../types'
import CandidateCard from '../components/CandidateCard'

const SLOTS = [
  { key: 'morning' as const, time: '11:00', label: '오전 11시', tone: 'bg-amber-600' },
  { key: 'afternoon' as const, time: '17:00', label: '오후 5시', tone: 'bg-orange-600' },
  { key: 'night' as const, time: '21:00', label: '밤 9시', tone: 'bg-indigo-700' },
]

export default function Dashboard() {
  const stats = useAsync(() => api.stats())
  const sources = useAsync(() => api.dataSources())
  const [cat, setCat] = useState<'beauty' | 'living' | 'food'>('beauty')
  const picks = useAsync(() => api.todayPicks(cat), [cat])
  const swap = (id: number | 'all') => api.swapPick(cat, id).then((d) => { picks.setData(d); toast(id === 'all' ? '오늘의 6편을 새 후보로 바꿨습니다' : '다른 후보로 바꿨습니다') }).catch((e) => toast(e.message, 'err'))
  const producedList = useAsync(() => api.candidates({ sort: 'updated', limit: 6, produced: 'yes', status: 'published,analyzing' }))
  const { toast, node } = useToast()
  const s = stats.data

  const [job, setJob] = useState<BulkState | null>(null)
  const [auto, setAuto] = useState<{ started: boolean; reason: string; enabled: boolean; hours: number; last_run: string | null } | null>(null)
  useEffect(() => {
    // 접속 자동 작업: 화면을 열 때 수집 → 쇼츠 검색 → 오늘 소싱을 스스로 시작(설정에서 끄거나 간격 조정)
    api.autoOnOpen().then((r) => { setAuto(r); if (r.started) { setJob(r.state); toast('접속 자동 작업 시작 — 채널 수집 → 쇼츠 검색 → 오늘 소싱') } }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      let running = false
      try { const st = await api.bulkStatus(); if (alive) { running = st.running; setJob((prev) => { if (prev?.running && !st.running && st.task === 'auto') { const sm = st.summary || {}; const so = sm.sourcing || {}; toast(st.error ? st.error : `접속 자동 작업 완료 — 채널 ID ${sm.resolve?.saved?.length ?? 0}개 확인 · 수집 ${sm.collect?.skipped ? '건너뜀' : `${sm.collect?.channels ?? 0}채널`} · 쇼츠 검색 ${sm.discover?.skipped ? '건너뜀' : `${(sm.discover?.created ?? 0) + (sm.discover_generic?.created ?? 0)}개 신규`} · 새 연예인 ${sm.celebrities?.registered ?? 0}명 · 후보 ${so.total_candidates ?? 0}/27, 추천 ${so.total_final ?? 0}/9 · 원본 연결 ${so.originals_status?.linked ?? 0}`, st.error ? 'err' : 'ok'); stats.reload(); picks.reload(); api.autoOnOpen().then(setAuto).catch(() => {}) } else if (prev?.running && !st.running && st.task === 'sourcing') { const sm = st.summary || {}; const rf = sm.stats_refresh; const ad = sm.auto_discovery; const ai = sm.ai_scoring; const ap = sm.ai_products; toast(`소싱 완료 — ${rf?.skipped ? `갱신 건너뜀(${rf.reason})` : `조회수 ${rf?.updated ?? 0}개 갱신`} · 자동 발굴 ${ad ? Object.values(ad.created as Record<string, number>).reduce((a, b) => a + b, 0) : 0}개 · AI 상품 추정 ${ap?.skipped ? '건너뜀' : `${ap?.identified ?? 0}건(연결 ${ap?.linked ?? 0})`} · AI 채점 ${ai?.skipped ? `건너뜀(${ai.reason})` : `${ai?.scored ?? 0}건`} · 기획안 ${sm.ai_plans?.skipped ? '건너뜀' : `${sm.ai_plans?.generated ?? 0}건`} · 후보 ${sm.total_candidates}/27, 추천 ${sm.total_final}/9`); stats.reload(); picks.reload() } return st }) } } catch {}
      if (alive) timer = setTimeout(tick, running ? 2000 : 15000)
    }
    tick()
    return () => { alive = false; if (timer) clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const run = async () => {
    try { setJob(await api.runSourcing()); toast('소싱 실행 시작 — 조회수 갱신 후 후보를 평가합니다') } catch (e: any) { toast(e.message, 'err') }
  }
  const running = !!job?.running

  if (stats.error) return <ErrorBox error={stats.error} onRetry={stats.reload} />
  if (!s) return <Spinner />
  const rep = s.latest_report

  return (
    <div className="space-y-6">
      {node}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">SHOPPULSE <span className="muted text-base font-normal">· 오늘 만들 쇼츠</span></h1>
          <p className="text-sm muted">{s.season.date} ({s.season.weekday}) · {s.season.season} · {s.season.region} · {s.season.events.length ? s.season.events.join(', ') : '특별 이벤트 없음'}</p>
          <p className="text-sm">{s.season.weather.status === 'ok' ? <>{s.season.weather.is_rain_or_snow ? '☔' : '☀'} {s.season.weather.label} · 현재 {s.season.weather.temperature}°C (체감 {s.season.weather.apparent}°C) · 습도 {s.season.weather.humidity}% · 오늘 {s.season.weather.today_min}~{s.season.weather.today_max}°C · 강수확률 {s.season.weather.precip_prob_max ?? '?'}% <span className="muted text-xs">· {s.season.weather.source}</span></> : <span className="muted">날씨 조회 불가: {s.season.weather.note}</span>}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-primary whitespace-nowrap" disabled={running} onClick={run}>{running ? '실행 중…' : '↻ 지금 새로 찾기'}</button>
                    {auto && <div className="w-full text-right text-[11px] muted">{auto.enabled ? `접속 시 자동 실행(${auto.hours}시간마다) · 마지막 ${auto.last_run ? fmt.datetime(auto.last_run) : '없음'}${auto.started ? ' · 지금 시작됨' : ` · ${auto.reason}`}` : '접속 자동 실행 꺼짐(설정)'}</div>}
        </div>
      </div>

      {job?.running && (
        <div className="card p-3 text-sm">
          <div className="flex items-center justify-between"><span>{job.task === 'auto' ? '접속 자동 작업' : job.task === 'sourcing' ? '오늘 소싱 실행' : job.task === 'collect' ? '영상 일괄 수집' : job.task === 'discover' ? '재편집 쇼츠 일괄 검색' : job.task === 'plans' ? 'AI 기획안 일괄 생성' : 'ID 일괄 조회'} <Badge tone="blue">진행 중</Badge> {job.current && <span className="muted">· {job.current}</span>}</span><span className="tabular-nums">{job.done} / {job.total}</span></div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded bg-stone-200 dark:bg-stone-700"><div className="h-full bg-stone-900 transition-all dark:bg-stone-100" style={{ width: `${job.total ? (job.done / job.total) * 100 : 0}%` }} /></div>
        </div>
      )}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">오늘의 6편 <span className="muted text-sm font-normal">· 시간대별 1·2순위 · 카드를 눌러 원본을 넣으면 쇼츠를 만들어 줍니다</span></h2>
          <div className="flex gap-1">{(['beauty', 'living', 'food'] as const).map((k) => <button key={k} className={cat === k ? 'btn-primary' : 'btn-ghost'} onClick={() => setCat(k)}>{LABELS.category[k]}</button>)}</div>
        </div>
        {picks.data && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs muted">
            <span>{picks.data.date} 추천 · 날마다 새 후보로 바뀝니다(한 번 추천한 후보는 {picks.data.cooldown_days}일 동안 다시 나오지 않음) · 남은 새 후보 {picks.data.pool.fresh_left}개</span>
            {picks.data.pool.recycled > 0 && <span className="text-amber-700 dark:text-amber-300">· 새 후보가 모자라 예전에 추천했던 후보 {picks.data.pool.recycled}개가 다시 나왔습니다</span>}
            <button className="btn-ghost ml-auto border border-stone-300 text-xs dark:border-stone-600" onClick={() => { if (confirm('오늘의 6편을 모두 다른 후보로 바꿀까요?')) swap('all') }}>🔄 오늘 6편 전부 바꾸기</button>
          </div>)}
        {picks.data && picks.data.pool.eligible === 0 && <div className="card p-6 text-sm muted">{LABELS.category[cat]} 후보가 없습니다. 「오늘 소싱 실행」으로 자동 발굴하거나 영상 상세에서 등록하세요.</div>}
        {picks.data && picks.data.pool.eligible > 0 && (() => {
          // 시간대별 1·2순위는 서버가 날짜별로 정해 기록한다(매일 바뀌고, 같은 날에는 그대로 유지)
          const cols = SLOTS.map((sl) => ({ ...sl, picks: (picks.data!.slots.find((x) => x.slot === sl.key)?.picks || []).map((p) => ({ c: p.candidate, how: p.how, recycled: p.recycled })) }))
          return (
            <div className="grid gap-4 md:grid-cols-3">
              {cols.map((col) => (
                <div key={col.key} className="space-y-3">
                  <div className={`rounded-2xl px-4 py-3 text-white ${col.tone}`}>
                    <div className="text-4xl font-black tracking-tight">{col.time}</div>
                    <div className="text-sm font-semibold opacity-90">{col.label} · {LABELS.category[cat]} 1·2순위</div>
                  </div>
                  {col.picks.length === 0 && <div className="card p-4 text-sm muted">이 시간대에 배정할 후보가 없습니다.</div>}
                  {col.picks.map((p, i) => (
                    <div key={p.c.id}>
                      <CandidateCard c={p.c} rankLabel={`${col.label} ${i + 1}순위`} showReason showGraph={false} studio />
                      <p className="mt-1 px-1 text-[11px] muted"><button className="mr-2 underline" title="이 후보 대신 다음 후보를 보여 줍니다. 넘긴 후보는 한동안 다시 나오지 않습니다." onClick={() => swap(p.c.id)}>🔄 다른 후보로</button>{p.recycled ? '(예전에 추천했던 후보) ' : ''}{p.how === 'slot' ? (p.c.slot_reason || '추천 시간대 일치') : `이 시간대 추천 후보가 모자라 점수순으로 배정 (원래 추천: ${p.c.recommended_slot ? LABELS.slot[p.c.recommended_slot] : '미지정'})`}</p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )
        })()}
        <p className="mt-2 text-[11px] muted">1순위가 이상하면 2순위로 바꿔 쓰세요. 「쇼츠 만들기」에서 원본 주소와 mp4 를 넣으면 20~30초 쇼츠가 만들어집니다. 「제작함」을 체크하면 목록에서 빠지고 아래에 쌓입니다.</p>
      </div>

      <div>
        <div className="mb-3 flex items-center justify-between"><h2 className="section-title">제작한 영상 <span className="muted text-sm font-normal">· 최근 6개</span></h2><Link to="/candidates?produced=yes" className="text-sm underline">전체 보기</Link></div>
        {producedList.data && producedList.data.items.length === 0 ? <div className="card p-4 text-sm muted">아직 「제작함」으로 체크한 후보가 없습니다.</div> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{(producedList.data?.items || []).map((c) => <CandidateCard key={c.id} c={c} />)}</div>
        )}
      </div>

      <details className="card p-4">
        <summary className="cursor-pointer text-sm font-semibold">자세히 보기 <span className="muted font-normal">· 통계 · 소싱 보고서 · 데이터 연결 상태 (평소엔 안 봐도 됩니다)</span></summary>
        <div className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="등록된 연예인 채널" value={s.channels_total} sub={`검증 완료 ${s.channels_verified}개 · 연예인 ${s.celebrities_total}명`} />
        <Stat label="누적 분석 영상" value={s.videos_total} sub={`원본 ${s.videos_original} · 재편집 쇼츠 ${s.videos_derived} (상품 확인 ${s.videos_derived_confirmed}) · 오늘 새로 발견 ${s.videos_new_today}`} />
        <Stat label="오늘 소싱 후보" value={s.candidates_today} sub={`전체 후보 ${s.candidates_total}개`} />
        <Stat label="오늘 최종 추천" value={s.final_today} sub="목표 9개 (3채널×3)" tone="green" />
        <Stat label="검증 대기 후보" value={s.pending_verification} sub={`중대 검증 항목 미해결 · 제작 완료 ${s.produced_total}개`} tone="amber" />
        <Stat label="마지막 데이터 수집" value={<span className="text-base">{fmt.datetime(s.last_collection_at)}</span>} sub={`최근 조회수 관측: ${fmt.datetime(s.last_snapshot_at)}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title">최근 소싱 보고서 {rep ? <span className="muted text-sm font-normal">· {rep.report_date} ({rep.trigger === 'manual' ? '수동' : '자동'})</span> : null}</h2>
            <Link to="/candidates" className="text-sm underline">후보 전체 보기</Link>
          </div>
          {rep && (rep.summary.auto_discovery || rep.summary.ai_scoring) && (
            <p className="mb-2 text-[11px] muted">
              {rep.summary.auto_discovery && <>자동 발굴 {Object.entries(rep.summary.auto_discovery.created as Record<string, number>).map(([k, n]) => `${LABELS.category[k]} ${n}`).join(' · ')} (쇼핑 재편집 쇼츠 풀 {Object.values(rep.summary.auto_discovery.pool as Record<string, number>).reduce((a, b) => a + b, 0)}개 · 제외: 쇼핑 아님 {rep.summary.auto_discovery.skipped.not_shopping}, 분류 불가 {rep.summary.auto_discovery.skipped.no_category}, 기간 밖 {rep.summary.auto_discovery.skipped.out_of_window ?? 0}{rep.summary.auto_discovery.legacy_retired ? `, 구버전 원본 후보 정리 ${rep.summary.auto_discovery.legacy_retired}` : ''}) · </>}
              {rep.summary.originals_status && <>원본 연결: 연결됨 {rep.summary.originals_status.linked} · <Link className="underline" to="/candidates?original_status=needs_review">확인 필요 {rep.summary.originals_status.needs_review}</Link> · 미발견 {rep.summary.originals_status.unresolved}{rep.summary.originals?.image_searched ? ` (썸네일 이미지 검색 ${rep.summary.originals.image_searched}건)` : ''}{rep.summary.segments ? ` · 장면 자동 ${rep.summary.segments.found}건` : ''} · </>}
              {rep.summary.ai_products && (rep.summary.ai_products.skipped ? <>AI 상품 추정 건너뜀 · </> : <>AI 상품 추정 {rep.summary.ai_products.identified}건(자동 연결 {rep.summary.ai_products.linked}) · </>)}
              {rep.summary.ai_plans && (rep.summary.ai_plans.skipped ? <>기획안 건너뜀 · </> : <>AI 기획안 {rep.summary.ai_plans.generated}건 생성{rep.summary.ai_plans.existing_today ? ` (오늘 생성된 ${rep.summary.ai_plans.existing_today}건 유지)` : ''} · </>)}
              {rep.summary.ai_scoring && (rep.summary.ai_scoring.skipped ? <>AI 채점 건너뜀: {rep.summary.ai_scoring.reason}</> : <>AI 1차 채점 {rep.summary.ai_scoring.scored}건{rep.summary.ai_scoring.failed?.length ? ` · 실패 ${rep.summary.ai_scoring.failed.length}` : ''}</>)}
            </p>
          )}
          {rep && [rep.summary.ai_scoring?.failed?.[0]?.error, rep.summary.ai_products?.failed?.[0]?.error, rep.summary.ai_plans?.failed?.[0]?.error].some(Boolean) && (
            <div className="mb-2 rounded-xl border border-red-200 bg-red-50 p-2 text-xs text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              <b>AI 호출 실패 사유</b> (첫 사례): {rep.summary.ai_scoring?.failed?.[0]?.error || rep.summary.ai_products?.failed?.[0]?.error || rep.summary.ai_plans?.failed?.[0]?.error}
              <div className="mt-1 text-[11px]">키 인증 실패면 .env 의 ANTHROPIC_API_KEY 를, "DLL" 이나 "import" 오류면 update.bat 로 최신 버전(직접 HTTP 호출 대체) 적용 후 다시 실행하세요.</div>
            </div>
          )}
          {!rep ? <p className="text-sm muted">아직 소싱을 실행하지 않았습니다. 「오늘 소싱 실행」을 눌러 저장된 후보를 평가하세요.</p> : (
            <div className="grid gap-3 md:grid-cols-3">
              {rep.categories.map((c: any) => (
                <div key={c.category} className="rounded-xl border border-stone-200 p-3 dark:border-stone-800">
                  <div className="flex items-center justify-between"><Badge tone={toneFor.category(c.category)}>{c.label}</Badge><span className="text-xs muted">후보 {c.found}/9{c.shorts !== undefined ? ` (쇼츠 ${c.shorts})` : ''} · 추천 {c.final_ids.length}/3</span></div>
                  <ul className="mt-2 space-y-1 text-sm">
                    {c.rows.slice(0, 3).map((r: any) => (
                      <li key={r.candidate_id} className="flex items-center gap-2"><div className="h-8 w-14 shrink-0 overflow-hidden rounded bg-stone-200 dark:bg-stone-800">{r.thumbnail_url && <img src={r.thumbnail_url} alt="" className="h-full w-full object-cover" onError={(e) => ((e.target as HTMLImageElement).style.visibility = 'hidden')} />}</div><div className="min-w-0"><Link to={`/candidates/${r.candidate_id}`} className="line-clamp-1 hover:underline">{r.title}</Link><div className="text-[11px] muted">{r.is_short ? '재편집 쇼츠' : '원본 영상'} · 조회 {fmt.compact(r.view_count)} · {r.score ?? '점수 없음'}{r.score !== null && r.score !== undefined && r.scorer ? `(${r.scorer === 'human' ? '사람' : r.scorer === 'ai' ? 'AI' : '간이'})` : ''}{r.grade ? ` · ${r.grade}` : ''}{r.recommended_slot ? <span title={r.slot_reason || ''}> · ⏰ {LABELS.slot[r.recommended_slot]}</span> : null}</div></div></li>
                    ))}
                    {c.rows.length === 0 && <li className="muted text-xs">후보 없음</li>}
                  </ul>
                  {c.note && <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{c.note}</p>}
                  {c.duplicates_from_previous_day?.length > 0 && <p className="mt-1 text-[11px] muted">전날 중복 {c.duplicates_from_previous_day.length}건(사유 기록)</p>}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card p-5">
          <h2 className="section-title mb-3">데이터 연결 상태</h2>
          <ul className="space-y-2 text-sm">
            {(sources.data || []).map((d) => (
              <li key={d.key} className="flex items-start justify-between gap-2">
                <div><div className="font-medium">{d.name}</div><div className="text-[11px] muted">{d.note}</div></div>
                <Badge tone={d.status === 'configured' ? 'green' : d.status === 'unavailable' ? 'gray' : 'amber'}>{d.status === 'configured' ? '사용 가능' : d.status === 'unavailable' ? '미구현' : '미설정'}</Badge>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-xl bg-stone-50 p-3 text-xs dark:bg-stone-800/60">
            <div className="font-medium">자동 소싱 스케줄러</div>
            <div className="muted">{s.scheduler.schedule} · {s.scheduler.auto_enabled ? `활성 (다음 실행 ${fmt.datetime(s.scheduler.next_run)})` : '비활성 (설정에서 켤 수 있음)'}</div>
            <div className="muted mt-1">{s.scheduler.note}</div>
          </div>
        </div>
      </div>
        </div>
      </details>
      <p className="text-[11px] muted">점수 모델: {s.scoring_name} · Outlier/VPH 등급은 SHOPPULSE 운영 참고 기준이며 vidIQ 공식 등급이 아닙니다. 그래프는 실제 관측 데이터만 사용합니다. 시간대 배치는 운영 가설입니다.</p>
    </div>
  )
}
