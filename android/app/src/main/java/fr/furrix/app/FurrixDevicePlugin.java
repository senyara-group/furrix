package fr.furrix.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.provider.CalendarContract;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Gestes vers les applications du téléphone : partager un lien Furrix, ajouter un événement à l'agenda.
 * Rien n'est envoyé par Furrix : Android ouvre l'application choisie par la personne.
 */
@CapacitorPlugin(name = "FurrixDevice")
public class FurrixDevicePlugin extends Plugin {

    @PluginMethod
    public void share(PluginCall call) {
        String url = call.getString("url");
        String title = call.getString("title", "Furrix");
        if (url == null || !url.startsWith("https://furrix.fr/")) {
            call.reject("Lien invalide");
            return;
        }
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_TEXT, url);
        send.putExtra(Intent.EXTRA_SUBJECT, title);
        try {
            getActivity().startActivity(Intent.createChooser(send, title));
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Partage indisponible");
        }
    }

    @PluginMethod
    public void openCalendar(PluginCall call) {
        String ics = call.getString("ics");
        String filename = call.getString("filename", "furrix.ics");
        String title = call.getString("title", "Furrix");
        Double begin = call.getDouble("begin");
        Double end = call.getDouble("end");
        if (ics == null || !ics.startsWith("BEGIN:VCALENDAR") || ics.length() > 20000
            || filename == null || !filename.matches("[a-z0-9-]{1,60}[.]ics") || begin == null || end == null) {
            call.reject("Événement invalide");
            return;
        }
        // 1. Une application qui ouvre les fichiers .ics (Agenda Google récent, Samsung, Outlook…).
        try {
            File dir = new File(getContext().getCacheDir(), "agenda");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("cache");
            File file = new File(dir, filename);
            try (FileOutputStream out = new FileOutputStream(file, false)) {
                out.write(ics.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, "text/calendar");
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (view.resolveActivity(getContext().getPackageManager()) != null) {
                getActivity().startActivity(Intent.createChooser(view, "Ajouter à l’agenda"));
                JSObject result = new JSObject();
                result.put("mode", "file");
                call.resolve(result);
                return;
            }
        } catch (Exception ignored) {
            // On passe au formulaire d'événement de l'agenda.
        }
        // 2. Sinon, le formulaire « nouvel événement » de l'agenda, prérempli avec les mêmes informations.
        Intent insert = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin.longValue())
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end.longValue())
            .putExtra(CalendarContract.Events.TITLE, title);
        String location = call.getString("location");
        if (location != null && !location.isEmpty()) insert.putExtra(CalendarContract.Events.EVENT_LOCATION, location);
        try {
            getActivity().startActivity(insert);
            JSObject result = new JSObject();
            result.put("mode", "insert");
            call.resolve(result);
        } catch (ActivityNotFoundException e) {
            call.reject("Aucune application d’agenda");
        }
    }
}
