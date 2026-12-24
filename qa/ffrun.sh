# Firefox: F=<folder holding geckodriver and FirefoxApp> bash qa/ffrun.sh <port>; needs xdotool, and Xvfb on :77.
D=$(mktemp -d); DISPLAY=:77 LIBGL_ALWAYS_SOFTWARE=1 HOME=$D "$F/geckodriver" --port=4478 >"$D/log" 2>&1 & G=$!
sleep 1; FIREFOX=$F/FirefoxApp/firefox timeout 100 node qa/webkit.mjs $1 2>&1 | grep -v "^ \|^const\|^$"; kill $G
