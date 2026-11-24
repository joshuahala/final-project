#!/bin/bash
# Sets the login password (APP_PASSWORD) on the deployed Lambda function.
# The password is typed here, never stored in the repo or shell history.
#
#   bash deploy/set-password.sh
set -euo pipefail

REGION=us-west-2
FUNCTION=time-tracker

read -rsp "New app password (min 8 chars): " PW; echo
read -rsp "Confirm password: " PW2; echo
[ "$PW" = "$PW2" ] || { echo "Passwords do not match."; exit 1; }
[ "${#PW}" -ge 8 ] || { echo "Use at least 8 characters."; exit 1; }

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

# Keep all the other environment variables and replace only APP_PASSWORD.
aws lambda get-function-configuration --region "$REGION" --function-name "$FUNCTION" \
  --query Environment.Variables --output json \
  | APP_PW="$PW" node -e "
      let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{
        const v=JSON.parse(s); v.APP_PASSWORD=process.env.APP_PW;
        process.stdout.write(JSON.stringify({Variables:v}));
      })" > "$TMP"

aws lambda update-function-configuration --region "$REGION" --function-name "$FUNCTION" \
  --environment "file://$TMP" --query "LastUpdateStatus" --output text
echo "Done. The new password applies once the update finishes."
