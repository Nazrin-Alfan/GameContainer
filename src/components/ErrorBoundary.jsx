import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('GameContainer UI Error:', error, info);
  }

  handleRecover = () => {
    this.setState({ hasError: false, error: null });
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || 'Terjadi kesalahan tak terduga pada tampilan.';

    return (
      <div className="fixed inset-0 flex items-center justify-center bg-[#041000] text-[#DCEBD2] p-6 select-none">
        <div className="unr-modal-panel relative w-full max-w-md p-7">
          <span className="unr-corner unr-corner--tl" />
          <span className="unr-corner unr-corner--tr" />
          <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-500/35 flex items-center justify-center text-red-400 font-bold text-lg mb-4">
            !
          </div>
          <h1 className="text-lg font-bold text-white">Terjadi Gangguan Tampilan</h1>
          <p className="text-xs text-[#DCEBD2]/75 mt-1.5 leading-relaxed">
            Komponen UI mengalami error sehingga tampilan sementara dialihkan ke mode pemulihan agar aplikasi tidak menjadi layar kosong.
          </p>

          <div className="mt-4 p-3 rounded-xl bg-[#041000] border border-white/10 text-xs font-mono text-red-300 break-words max-h-32 overflow-y-auto">
            {message}
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 mt-6">
            <button
              type="button"
              onClick={this.handleRecover}
              className="px-4 py-2 rounded-xl bg-[#0D2405] hover:bg-[#12340A] border border-white/14 text-xs font-semibold text-white transition"
            >
              Coba Pulihkan
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      </div>
    );
  }
}
