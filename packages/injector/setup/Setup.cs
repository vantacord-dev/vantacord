// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord Injector Setup: installs the injector app for the current user. The packed injector
// (the release's injector zip) is embedded as the resource "injector.zip"; scripts/release.ts
// compiles this file with the .NET Framework compiler that ships with Windows.
//
// Installs to %LOCALAPPDATA%\Programs\Vantacord Injector, adds a Start menu shortcut and an
// Apps & features entry (uninstall.cmd), then starts the injector. No administrator rights.

using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup
{
    const string Name = "Vantacord Injector";
    const string ExeName = "Vantacord Injector.exe";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VantacordInjector";

    [STAThread]
    static int Main()
    {
        try
        {
            // Started by the injector's update button, which quits right after: give it time to close.
            for (int i = 0; i < 30 && InjectorRunning(); i++) System.Threading.Thread.Sleep(500);
            if (InjectorRunning())
            {
                Show("Close Vantacord Injector, then run Setup again.", MessageBoxIcon.Warning);
                return 1;
            }

            string dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name);
            Install(dir);
            WriteUninstaller(dir);
            CreateShortcut(ShortcutPath(), Path.Combine(dir, ExeName), dir);
            Register(dir);

            Process.Start(new ProcessStartInfo(Path.Combine(dir, ExeName)) { WorkingDirectory = dir });
            return 0;
        }
        catch (Exception error)
        {
            Show("Setup failed: " + error.Message, MessageBoxIcon.Error);
            return 1;
        }
    }

    static bool InjectorRunning()
    {
        return Process.GetProcessesByName(Path.GetFileNameWithoutExtension(ExeName)).Length > 0;
    }

    /// Extracts next to the target first, so a failed extraction leaves the old install untouched.
    static void Install(string dir)
    {
        string staging = dir + ".new";
        if (Directory.Exists(staging)) Directory.Delete(staging, true);
        using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("injector.zip"))
        {
            if (resource == null) throw new InvalidDataException("this installer is damaged (no injector inside)");
            using (var zip = new ZipArchive(resource, ZipArchiveMode.Read))
                zip.ExtractToDirectory(staging); // refuses entries that point outside staging
        }
        string extracted = Path.Combine(staging, Name);
        if (!File.Exists(Path.Combine(extracted, ExeName)))
            throw new InvalidDataException("this installer is damaged (" + ExeName + " missing)");

        // Only ever delete a folder that holds our own app.
        if (Directory.Exists(dir))
        {
            if (!File.Exists(Path.Combine(dir, ExeName)))
                throw new IOException(dir + " exists and is not a Vantacord Injector install; remove it first");
            Directory.Delete(dir, true);
        }
        Directory.Move(extracted, dir);
        Directory.Delete(staging, true);
    }

    static string ShortcutPath()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk");
    }

    /// uninstall.cmd removes the shortcut, the Apps & features entry and the app folder. Vantacord
    /// itself (in Discord, and its data in %APPDATA%\Vantacord) is removed from inside the injector.
    static void WriteUninstaller(string dir)
    {
        string script =
            "@echo off\r\n" +
            // Every Electron process of the app holds files open; close them all and wait before deleting.
            "taskkill /f /im \"" + ExeName + "\" >nul 2>&1\r\n" +
            "set n=0\r\n" +
            ":wait\r\n" +
            "set /a n+=1\r\n" +
            "if %n% lss 30 tasklist /fi \"imagename eq " + ExeName + "\" | find /i \"" + ExeName + "\" >nul && (ping -n 2 127.0.0.1 >nul & goto wait)\r\n" +
            "del \"" + ShortcutPath() + "\" >nul 2>&1\r\n" +
            "reg delete \"HKCU\\" + UninstallKey + "\" /f >nul 2>&1\r\n" +
            // (goto) ends the script first, so the folder holding it can be removed.
            "cd /d \"%TEMP%\" & (goto) 2>nul & rmdir /s /q \"" + dir + "\"\r\n";
        File.WriteAllText(Path.Combine(dir, "uninstall.cmd"), script);
    }

    static void CreateShortcut(string lnk, string target, string workingDir)
    {
        // WScript.Shell through late binding: no COM interop assembly needed.
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        object shortcut = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
        Type type = shortcut.GetType();
        type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { target });
        type.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDir });
        type.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "Install, update and remove Vantacord" });
        type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { IconPath(workingDir) + ",0" });
        type.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
    }

    // Electron's exe keeps Electron's icon; the injector ships its own .ico next to its code.
    static string IconPath(string dir) { return Path.Combine(dir, "resources", "app", "icon.ico"); }

    static void Register(string dir)
    {
        long sizeKb = 0;
        foreach (string file in Directory.GetFiles(dir, "*", SearchOption.AllDirectories)) sizeKb += new FileInfo(file).Length / 1024;
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", Name);
            key.SetValue("DisplayVersion", SetupInfo.Version);
            key.SetValue("Publisher", "Vantacord");
            key.SetValue("InstallLocation", dir);
            key.SetValue("DisplayIcon", IconPath(dir));
            key.SetValue("UninstallString", "\"" + Path.Combine(dir, "uninstall.cmd") + "\"");
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            key.SetValue("EstimatedSize", (int)Math.Min(sizeKb, int.MaxValue), RegistryValueKind.DWord);
        }
    }

    static void Show(string message, MessageBoxIcon icon)
    {
        MessageBox.Show(message, "Vantacord Injector Setup", MessageBoxButtons.OK, icon);
    }
}
