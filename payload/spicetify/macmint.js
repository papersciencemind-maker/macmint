// MacMint for Spotify: the cover of what is playing, for the theme to blur behind the window.
(function macmint() {
  const S = window.Spicetify;
  if (!S?.Player?.addEventListener) return void setTimeout(macmint, 300);
  const paint = () => {
    const data = S.Player.data?.item?.metadata;
    const image = data?.image_xlarge_url || data?.image_url;
    if (image) document.documentElement.style.setProperty("--mm-cover", `url("${image.replace("spotify:image:", "https://i.scdn.co/image/")}")`);
    else if (!S.Player.data) setTimeout(paint, 1000);   // not told yet at the start
  };
  S.Player.addEventListener("songchange", paint);
  paint();
})();
