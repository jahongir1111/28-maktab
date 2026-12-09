package uz.maktab28.localproxy

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/**
 * The live room in the app while the school's server is a computer in the same Wi-Fi (http://192.168.x.y:4000):
 * browsers — Android's web view too — give the camera and the microphone only to a secure page (https, or this
 * device's own http://localhost). This forwarder listens on 127.0.0.1 only and passes every byte unchanged to
 * that computer, so the web view opens the very same room page at http://localhost:<port>/… — a secure context —
 * and the front camera works. It sees no secret (the session cookie stays in the web view), changes nothing, and
 * nothing outside this phone can reach it. With an https server it is not used at all.
 */
class LocalProxyModule : Module() {
  private var server: ServerSocket? = null
  private var target: String? = null

  override fun definition() = ModuleDefinition {
    Name("M28LocalProxy")

    /** Starts (or keeps) the forwarder to host:port and returns its local port. */
    AsyncFunction("start") { host: String, port: Int ->
      synchronized(this@LocalProxyModule) {
        val key = "$host:$port"
        val running = server
        if (running != null && !running.isClosed && target == key) {
          running.localPort
        } else {
          stopServer()
          val listener = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
          server = listener
          target = key
          thread(name = "m28-proxy-accept", isDaemon = true) { acceptLoop(listener, host, port) }
          listener.localPort
        }
      }
    }

    AsyncFunction("stop") {
      synchronized(this@LocalProxyModule) { stopServer() }
    }

    OnDestroy {
      synchronized(this@LocalProxyModule) { stopServer() }
    }
  }

  private fun stopServer() {
    try {
      server?.close()
    } catch (ignored: Exception) {
    }
    server = null
    target = null
  }

  private fun acceptLoop(listener: ServerSocket, host: String, port: Int) {
    while (!listener.isClosed) {
      val client: Socket = try {
        listener.accept()
      } catch (ignored: Exception) {
        break
      }
      thread(name = "m28-proxy-conn", isDaemon = true) { forward(client, host, port) }
    }
  }

  private fun forward(client: Socket, host: String, port: Int) {
    val upstream = Socket()
    try {
      upstream.connect(InetSocketAddress(host, port), 10_000)
      upstream.tcpNoDelay = true
      client.tcpNoDelay = true
      val up = thread(name = "m28-proxy-up", isDaemon = true) { pipe(client.getInputStream(), upstream.getOutputStream(), upstream) }
      pipe(upstream.getInputStream(), client.getOutputStream(), client)
      up.join(5_000)
    } catch (ignored: Exception) {
    } finally {
      closeQuietly(client)
      closeQuietly(upstream)
    }
  }

  /** Copies until the end of `input`, then tells the other side that nothing more comes. */
  private fun pipe(input: InputStream, output: OutputStream, receiver: Socket) {
    val buffer = ByteArray(32 * 1024)
    try {
      while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        output.write(buffer, 0, n)
        output.flush()
      }
    } catch (ignored: Exception) {
    } finally {
      try {
        receiver.shutdownOutput()
      } catch (ignored: Exception) {
      }
    }
  }

  private fun closeQuietly(socket: Socket) {
    try {
      socket.close()
    } catch (ignored: Exception) {
    }
  }
}
