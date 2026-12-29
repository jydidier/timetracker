/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

package io.github.jydidier.timetracker;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;

/**
 * Saves a file where the user chooses, as the web view cannot download what a page
 * generates. The system shows the choice: no permission is needed.
 */
@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {

    /** name, type and data, in base64. Resolves with isSaved, false when the user gave up. */
    @PluginMethod
    public void save(PluginCall call) {
        if (call.getString("name") == null || call.getString("type") == null || call.getString("data") == null) {
            call.reject("name, type and data are required");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(call.getString("type"));
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        startActivityForResult(call, intent, "write");
    }

    @ActivityCallback
    private void write(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent answer = result.getData();
        Uri uri = answer == null ? null : answer.getData();
        boolean isSaved = result.getResultCode() == Activity.RESULT_OK && uri != null;
        if (isSaved) {
            // "wt" empties a file which is replaced
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (stream == null) throw new IOException("The file cannot be written");
                stream.write(Base64.decode(call.getString("data"), Base64.DEFAULT));
            } catch (IOException | RuntimeException error) {
                call.reject(error.getMessage(), error);
                return;
            }
        }
        JSObject answered = new JSObject();
        answered.put("isSaved", isSaved);
        call.resolve(answered);
    }
}
