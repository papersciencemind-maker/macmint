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

// Portal mode: the window is a hole through everything to the desktop wallpaper, sharp and exactly in place
// (as in MacMint's menu). The wallpaper is a copy made by wallpaper.sh; on or off in the profile menu.
(function portal() {
  const S = window.Spicetify;
  if (!S?.Menu?.Item || !S?.LocalStorage) return void setTimeout(portal, 300);
  const KEY = "macmint:portal", root = document.documentElement;
  const picture = new Image();
  let on = S.LocalStorage.get(KEY) !== "off", last = "", timer = 0;

  const place = () => {
    if (!picture.naturalWidth) return;
    const zoom = window.outerWidth / window.innerWidth || 1;      // Ctrl +/-: the screen is told in unzoomed pixels
    const box = document.querySelector(".Root__top-container")?.getBoundingClientRect();
    if (!box) return;
    const sw = screen.width, sh = screen.height, iw = picture.naturalWidth, ih = picture.naturalHeight;
    const s = Math.max(sw / iw, sh / ih);                          // "zoom", as Cinnamon lays it
    const values = [iw * s / zoom, ih * s / zoom,
      ((sw - iw * s) / 2 - window.screenX) / zoom - box.left, ((sh - ih * s) / 2 - window.screenY) / zoom - box.top];
    if (String(values) === last) return;
    last = String(values);
    ["--mm-bw", "--mm-bh", "--mm-bx", "--mm-by"].forEach((name, i) => root.style.setProperty(name, values[i] + "px"));
  };

  const show = () => {
    root.classList.toggle("mm-portal", on);
    clearInterval(timer);
    last = "";
    if (on) { place(); timer = setInterval(place, 33); }           // a window is not told when it is moved
  };

  picture.onload = show;
  picture.src = "mm-wall.jpg";
  new S.Menu.Item("Portal mode (MacMint)", on, (item) => {
    on = !on;
    item.isEnabled = on;
    S.LocalStorage.set(KEY, on ? "on" : "off");
    show();
  }).register();
  show();
})();
