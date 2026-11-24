#!/bin/sh
# Lambda Web Adapter runs this script, then forwards requests to the server on $PORT.
exec node server/dist/index.js
