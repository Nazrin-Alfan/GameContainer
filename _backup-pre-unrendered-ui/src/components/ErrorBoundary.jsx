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
      <div className="fixed inset-0 flex items-center justify-center bg-[#0B0D12] text-[#F3F5F9] p-6 select-none">
        <div className="w-full max-w-md rounded-2xl bg-[#121620] border border-white/14 p-7 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.85)]">
          <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-500/35 flex items-center justify-center text-red-400 font-bold text-lg mb-4">
            !
          </div>
          <h1 className="text-lg font-bold text-[#F3F5F9]">Terjadi Gangguan Tampilan</h1>
          <p className="text-xs text-[#A6B0C3] mt-1.5 leading-relaxed">
            Komponen UI mengalami error sehingga tampilan sementara dialihkan ke mode pemulihan agar aplikasi tidak menjadi layar kosong.
          </p>

          <div className="mt-4 p-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs font-mono text-red-300 break-words max-h-32 overflow-y-auto">
            {message}
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 mt-6">
            <button
              type="button"
              onClick={this.handleRecover}
              className="px-4 py-2 rounded-xl bg-[#1A202E] hover:bg-[#232B3D] border border-white/12 text-xs font-semibold text-[#F3F5F9] transition"
            >
              Coba Pulihkan
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white transition"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      </div>
    );
  }
}
