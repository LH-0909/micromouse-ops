/* Hosted pages use browser computation; local Python launch remains supported. */
window.MICROMOUSE_STATIC = window.MICROMOUSE_STATIC ?? (!['localhost','127.0.0.1','[::1]'].includes(location.hostname) || new URLSearchParams(location.search).has('static'));
