import { BUSINESSES, BUSINESS_LABELS, BUSINESS_SUBTITLES } from '../lib/business'

// Asked when the app is opened, only of people who work in both businesses.
function BusinessChooser({ onPick }) {
  return (
    <main className="vip-biz-choose">
      <img src="/vipsar-wordmark-light.svg" alt="VIPSAR" className="vip-biz-choose-mark" />
      <h1 className="vip-biz-choose-title">Which business?</h1>
      {BUSINESSES.map((b) => (
        <button key={b} type="button" className={`vip-biz-choice vip-biz-${b}`} onClick={() => onPick(b)}>
          <span className="vip-biz-choice-name">{BUSINESS_LABELS[b]}</span>
          <span className="vip-biz-choice-sub">{BUSINESS_SUBTITLES[b]}</span>
        </button>
      ))}
    </main>
  )
}

export default BusinessChooser
