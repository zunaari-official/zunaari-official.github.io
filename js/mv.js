// zunaari music - mv.js
// 楽曲ページのMV。サムネイルを押したときだけ YouTube の埋め込みを読み込む（軽量方式）。
// - ページを開いた時点では YouTube へ一切接続しない（画像はサイト内のもの）。
// - JSが動かない環境では、サムネイルがそのまま YouTube へのリンクとして働く。
// - 埋め込みは youtube-nocookie.com（プライバシー強化モード）を使う。

(function () {
  var players = document.querySelectorAll('.mv-player[data-video-id]');
  Array.prototype.forEach.call(players, function (player) {
    var poster = player.querySelector('.mv-player__poster');
    var id = player.getAttribute('data-video-id');
    if (!poster || !/^[A-Za-z0-9_-]{11}$/.test(id)) {
      return;
    }
    poster.addEventListener('click', function (event) {
      // 新しいタブで開く操作（Ctrl/⌘/Shift/中クリック）はリンクのまま YouTube を開く
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      var iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
      iframe.title = (player.getAttribute('data-title') || 'Music Video') + '（YouTube）';
      iframe.width = '960';
      iframe.height = '540';
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      iframe.allowFullscreen = true;
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      player.replaceChild(iframe, poster);
      player.classList.add('is-playing');
      iframe.focus();
    });
  });
})();
