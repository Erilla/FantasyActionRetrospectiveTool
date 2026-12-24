pkill -x MiniBrowser; pkill -x WebKitWebDriver; sleep 0.5; (DISPLAY=:77 WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 LIBGL_ALWAYS_SOFTWARE=1 GALLIUM_DRIVER=softpipe WEBKIT_DISABLE_COMPOSITING_MODE=1 WEBKIT_SKIA_ENABLE_CPU_RENDERING=1 setsid WebKitWebDriver --port=4477 >/dev/null 2>&1 &); sleep 1
timeout 200 node qa/webkit.mjs $1 2>&1 | grep -v "^ \|^const\|^$"
