import { useRef, useState } from 'react'
import { clock, fileProblem, samples, type Clip } from './video/media'
import Player from './video/Player'
import { Icon } from './ui/Icon'

export default function App() {
  const [clip, setClip] = useState<Clip | null>(null)
  const [error, setError] = useState<string>()
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const help = useRef<HTMLDialogElement>(null)
  const importButton = useRef<HTMLButtonElement>(null)

  function openFile(file?: File) {
    if (!file) return
    const problem = fileProblem(file)
    if (problem) return setError(problem)
    setError(undefined)
    setClip({ source: 'local', file })
  }

  return <>
    <header>
      <div className="wrap bar">
        <div className="brand"><img src="./mark.svg" alt="" width="38" height="38"/>KINEMA</div>
        <span className="status" role="status">{clip ? 'Workspace' : 'Ready'}</span>
        <button className="round" aria-label="Help" onClick={() => help.current?.showModal()}>
          <Icon name="help" size={22}/>
        </button>
      </div>
    </header>
    <main className={clip ? 'wrap session' : 'wrap'}>
      {clip ? <Player clip={clip} close={() => {
        setClip(null)
        requestAnimationFrame(() => importButton.current?.focus())
      }} /> : <>
        <section className={'hero' + (dragging ? ' dragging' : '')}
          onDragOver={event => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
          }}
          onDrop={event => {
            event.preventDefault()
            setDragging(false)
            openFile(event.dataTransfer.files[0])
          }}>
          <div className="diagram" aria-hidden="true"/>
          <div className="intro">
            <div className="eyebrow"><Icon name="wave" size={21}/>New session</div>
            <h1>Motion analysis</h1>
            <p>Review motion and sound in your videos.</p>
            <div className="actions">
              <input ref={picker} type="file" accept="video/*,.mov,.mp4,.m4v" hidden
                onChange={event => {
                  openFile(event.target.files?.[0])
                  event.target.value = ''
                }}/>
              <button ref={importButton} className="primary" onClick={() => picker.current?.click()}>
                <Icon name="plus" size={22}/>Import video
              </button>
              <span>{dragging ? 'Drop video here' : 'or drag and drop'}</span>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </section>

        <section className="examples" aria-labelledby="sample-heading">
          <h2 id="sample-heading">Sample videos</h2>
          <div className="cards">
            {samples.map(sample => <button key={sample.id} className="card"
              onClick={() => { setError(undefined); setClip({ source: 'sample', sample }) }}>
              <span className="thumbnail">
                <img src={'./samples/' + sample.id + '.webp'} alt=""/>
                <span className="play"><Icon name="play" size={16}/></span>
                <span className="time">{clock(sample.seconds)}</span>
              </span>
              <span className="caption">{sample.title}<Icon name="arrow" size={18}/></span>
            </button>)}
          </div>
        </section>
      </>}
    </main>
    <footer className="wrap">
      <Icon name="shield" size={17}/>Your videos stay on this device.
      <span>v1.0.0</span>
    </footer>
    <dialog ref={help} aria-labelledby="help-title">
      <div className="viewer-heading">
        <h2 id="help-title">Using Kinema</h2>
        <button className="round" aria-label="Close help" onClick={() => help.current?.close()}><Icon name="close"/></button>
      </div>
      <h3>Open a video</h3>
      <p>Choose Import video to open Photos or Files. Try a sample to explore playback. The samples are silent simulations.</p>
      <h3>Video</h3>
      <p>Scrub or step from frame zero. The counter shows the frame index and total count. Verified means the decoded timestamp matches the file index. Playback rate may differ from capture rate, especially in slow motion.</p>
      <h3>Calibrate</h3>
      <p>Pause on a verified frame. Mark both ends of a known distance in the plane of motion. Hold and drag to magnify, or use the arrow buttons to position each point.</p>
      <h3>Audio</h3>
      <p>Open a short clip with sound. Tap the waveform to seek, mark an impact or select a detected peak to adjust its timestamp. Sample spacing alone does not establish accuracy.</p>
      <h3>Track</h3>
      <p>Mark one object on a verified frame. Auto-advance steps after each new mark. For Auto-track, choose a patch that includes a distinctive edge. If tracking pauses, correct the point and start again.</p>
      <h3>Analysis and export</h3>
      <p>Confirm timing and calibrate to measure speed and acceleration. Tap a plot to inspect a frame. Confirm the upward axis for gravity. Review audio peaks before interpreting bounces. Save CSV or JSON before closing the video.</p>
      <h3>Use offline</h3>
      <p>In Safari, choose Share → Add to Home Screen. Open Kinema once online to cache the app and samples. Imported videos stay in memory only for the current session.</p>
    </dialog>
  </>
}
