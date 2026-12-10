import React, { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import jsQR from 'jsqr';

export function CustomerQr({ address }) {
  return <div className="customer-qr">
    <QRCodeSVG value={address} size={256} level="M" marginSize={4} title="Your LoyaltyLink customer ID" />
    <p className="field-note">Show this code at checkout.</p>
  </div>;
}

function decodeFrame(source, width, height, canvas, limit) {
  if (!width || !height) return null;
  const scale = Math.min(1, limit / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height)?.data ?? null;
}

export function CustomerQrScanner({ onRead, onClose }) {
  const video = useRef(null);
  const callback = useRef(onRead);
  callback.current = onRead;
  const mounted = useRef(false);
  const [status, setStatus] = useState('Waiting for camera permission…');
  const [error, setError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);

  function accept(value) {
    const problem = callback.current(value);
    if (problem && mounted.current) setError(problem);
    return !problem;
  }

  useEffect(() => {
    mounted.current = true;
    let active = true;
    let stream;
    let timer;
    const canvas = document.createElement('canvas');
    const element = video.current;

    function stop() {
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
    }

    function scan() {
      if (!active) return;
      try {
        if (element.readyState >= 2) {
          const value = decodeFrame(element, element.videoWidth, element.videoHeight, canvas, 720);
          if (value && accept(value)) { stop(); return; }
        }
        timer = setTimeout(scan, 240);
      } catch {
        stop();
        if (active) { setCameraReady(false); setStatus('Could not read camera frames. Use a QR image or enter the ID manually.'); }
      }
    }

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('Camera access requires HTTPS or localhost and a supported browser.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (!active) { stop(); return; }
        element.srcObject = stream;
        await element.play();
        if (!active) { stop(); return; }
        setCameraReady(true);
        setStatus('Position the customer QR code in the camera.');
        scan();
      } catch {
        stop();
        if (active) setStatus('Camera unavailable or permission denied. Upload a QR image or enter the ID manually.');
      }
    }

    start();
    return () => { active = false; mounted.current = false; stop(); };
  }, []);

  async function readImage(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || imageBusy) return;
    setError('');
    if (file.size > 15 * 1024 * 1024) { setError('Choose an image smaller than 15 MB.'); return; }
    setImageBusy(true);
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      if (!mounted.current) return;
      const value = decodeFrame(bitmap, bitmap.width, bitmap.height, document.createElement('canvas'), 1200);
      if (!value) setError('No QR code found in this image. Try a clear, closer image.');
      else accept(value);
    } catch {
      if (mounted.current) setError('Could not open this image. Try a PNG or JPEG image.');
    } finally {
      bitmap?.close();
      if (mounted.current) setImageBusy(false);
    }
  }

  return <section className="qr-scanner" aria-label="Scan customer QR code">
    <header className="panel-heading"><h3>Scan customer QR code</h3><button type="button" className="text-button" onClick={onClose}>Close</button></header>
    <video ref={video} muted playsInline hidden={!cameraReady} aria-label="Camera preview" />
    <p className="field-note" role="status">{status}</p>
    <label>Or upload a QR image<input type="file" accept="image/*" disabled={imageBusy} onChange={readImage} /></label>
    {error && <p className="field-note qr-error" role="alert">{error}</p>}
  </section>;
}
