import { Socket } from 'socket.io-client';

export interface VoiceCallbacks {
  onLocalLevel: (speaking: boolean, level: number) => void;
  onStatusChange: (status: 'off' | 'ready' | 'active' | 'denied') => void;
}

export class VoiceChatManager {
  private socket: Socket;
  private callbacks: VoiceCallbacks;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private remoteAudios = new Map<string, HTMLAudioElement>();
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private meterRaf = 0;
  private muted = true;
  private lastEmitTime = 0;
  private lastSpeaking = false;

  constructor(socket: Socket, callbacks: VoiceCallbacks) {
    this.socket = socket;
    this.callbacks = callbacks;

    this.socket.on('voice_signal', async (payload: { fromId: string; signal: unknown }) => {
      await this.handleSignal(payload.fromId, payload.signal as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit });
    });
  }

  public async enableMic(): Promise<boolean> {
    if (this.localStream) {
      this.setMuted(false);
      return true;
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.callbacks.onStatusChange('denied');
        return false;
      }
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      this.setupVolumeMeter(this.localStream);
      this.setMuted(false);
      this.callbacks.onStatusChange('active');
      return true;
    } catch {
      this.callbacks.onStatusChange('denied');
      return false;
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = !m;
      });
      this.callbacks.onStatusChange(m ? 'ready' : 'active');
    } else {
      this.callbacks.onStatusChange('off');
    }
    if (m) {
      this.callbacks.onLocalLevel(false, 0);
      this.socket.emit('voice_level', { speaking: false, level: 0 });
    }
  }

  public isMuted() {
    return this.muted;
  }

  public async connectToPeers(peerIds: string[], myId: string) {
    if (!this.localStream) return;
    for (const pid of peerIds) {
      if (pid === myId || this.peers.has(pid)) continue;
      // Deterministic initiator so two peers don't glare
      if (myId < pid) {
        const pc = this.createPeer(pid);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.socket.emit('voice_signal', { toId: pid, signal: { sdp: pc.localDescription } });
      }
    }
  }

  private createPeer(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => pc.addTrack(track, this.localStream!));
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.socket.emit('voice_signal', { toId: peerId, signal: { candidate: e.candidate } });
      }
    };

    pc.ontrack = (e) => {
      let audio = this.remoteAudios.get(peerId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        this.remoteAudios.set(peerId, audio);
      }
      audio.srcObject = e.streams[0];
    };

    this.peers.set(peerId, pc);
    return pc;
  }

  private async handleSignal(fromId: string, signal: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
    try {
      let pc = this.peers.get(fromId);
      if (!pc) pc = this.createPeer(fromId);

      if (signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (signal.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.socket.emit('voice_signal', { toId: fromId, signal: { sdp: pc.localDescription } });
        }
      } else if (signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch {
      // Ignore transient ICE negotiation errors
    }
  }

  private setupVolumeMeter(stream: MediaStream) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.audioCtx = new AC();
    const src = this.audioCtx.createMediaStreamSource(stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    src.connect(this.analyser);

    const data = new Uint8Array(this.analyser.frequencyBinCount);
    const poll = () => {
      this.meterRaf = requestAnimationFrame(poll);
      if (!this.analyser || this.muted) return;
      this.analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      const level = Math.min(1, rms * 5.2);
      const speaking = level > 0.12;
      this.callbacks.onLocalLevel(speaking, level);

      const now = performance.now();
      if (speaking !== this.lastSpeaking || (speaking && now - this.lastEmitTime > 140)) {
        this.lastSpeaking = speaking;
        this.lastEmitTime = now;
        this.socket.emit('voice_level', { speaking, level });
      }
    };
    poll();
  }

  public dispose() {
    cancelAnimationFrame(this.meterRaf);
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.peers.forEach((pc) => pc.close());
    this.peers.clear();
    this.remoteAudios.forEach((a) => {
      a.srcObject = null;
    });
    this.remoteAudios.clear();
    this.audioCtx?.close().catch(() => {});
  }
}
